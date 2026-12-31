import {
  addToHistory,
  applyMove,
  type BoardShape,
  type Card,
  compareAtTimeout,
  createGame,
  type FinalStanding,
  foundationCount,
  type GameHistory,
  type GameState,
  isCleared,
  MATCH_RULES,
  type MatchEndMessage,
  type MatchFormat,
  type MatchMode,
  type MatchRules,
  type MatchSnapshot,
  type Move,
  type MoveAcceptedMessage,
  type MoveRejectedMessage,
  type OpponentProgress,
  type PlayerInfo,
  type ServerTime,
  startHistory,
  toBoardShape,
  toVisibleState,
  type UndoAcceptedMessage,
  undoLast,
} from "@solitaire-clash/shared";

export interface MatchOptions {
  readonly matchId: string;
  readonly mode: MatchMode;
  readonly format: MatchFormat;
  readonly players: readonly [PlayerInfo, PlayerInfo];
  /** The shuffled deck. Both players get this same one. */
  readonly deck: readonly Card[];
  readonly startsAt: ServerTime;
  /** Null if there is no time limit. */
  readonly endsAt: ServerTime | null;
}

export interface MatchResult {
  /** Null means a draw. */
  readonly winnerId: string | null;
  readonly reason: MatchEndMessage["reason"];
  readonly forfeit: MatchEndMessage["forfeit"];
  readonly endedAt: ServerTime;
}

export type PlayResult =
  | { readonly type: "ignored" }
  | { readonly type: "rejected"; readonly message: MoveRejectedMessage }
  | { readonly type: "accepted"; readonly move: Move; readonly message: MoveAcceptedMessage };

export type UndoResult =
  | Exclude<PlayResult, { readonly type: "accepted" }>
  | { readonly type: "accepted"; readonly message: UndoAcceptedMessage };

interface Side {
  readonly info: PlayerInfo;
  history: GameHistory<GameState>;
  /** When the number of cards on the foundations last changed, on this player's clock. */
  foundationCountSince: ServerTime;
  /** How far undos have moved this player's clock ahead of the server's. */
  penaltyMs: number;
  /** When this player loses if they do not come back. Null while they are connected. */
  graceEndsAt: ServerTime | null;
  /** The board as the opponent knows it, which is a little behind the real one. */
  shownBoard: BoardShape;
}

/** One match: both games, the clock and the result. Knows nothing about the network. */
export class Match {
  readonly matchId: string;
  readonly mode: MatchMode;
  readonly format: MatchFormat;
  readonly rules: MatchRules;
  readonly startsAt: ServerTime;
  readonly endsAt: ServerTime | null;
  readonly #sides: readonly [Side, Side];
  #lastActionAt: ServerTime = 0;
  #result: MatchResult | null = null;

  constructor(options: MatchOptions) {
    this.matchId = options.matchId;
    this.mode = options.mode;
    this.format = options.format;
    this.rules = MATCH_RULES[options.mode];
    this.startsAt = options.startsAt;
    this.endsAt = options.endsAt;
    const game = createGame(options.deck);
    const createSide = (info: PlayerInfo): Side => ({
      info,
      history: startHistory(game),
      foundationCountSince: options.startsAt,
      penaltyMs: 0,
      graceEndsAt: null,
      shownBoard: toBoardShape(game),
    });
    this.#sides = [createSide(options.players[0]), createSide(options.players[1])];
  }

  /** Null while the match is not decided. Never changes once set. */
  get result(): MatchResult | null {
    return this.#result;
  }

  moveCount(playerId: string): number {
    return this.#side(playerId).history.state.moveCount;
  }

  /** How many of the player's moves were not undone. */
  keptMoves(playerId: string): number {
    return this.#side(playerId).history.past.length;
  }

  /** The player's connection was lost. They have until `graceEndsAt` to come back. */
  disconnected(playerId: string, graceEndsAt: ServerTime): void {
    this.#side(playerId).graceEndsAt = graceEndsAt;
  }

  reconnected(playerId: string): void {
    this.#side(playerId).graceEndsAt = null;
  }

  /** Handles a `move` message. `payload` is untrusted: it can be anything. */
  play(playerId: string, payload: unknown, now: ServerTime): PlayResult {
    const side = this.#side(playerId);
    const { seq, refused } = this.#check(side, payload, now);
    if (refused !== null) return refused;

    // applyMove checks the shape of the move too, and answers "malformed".
    const { move } = payload as { readonly move: Move };
    const played = applyMove(side.history.state, move);
    if (!played.ok) return this.#reject(side, played.reason);

    this.#update(side, addToHistory(side.history, played.state), now);
    this.settle(now);
    return { type: "accepted", move, message: { seq, revealed: played.revealed } };
  }

  /** Handles an `undo` message. `payload` is untrusted: it can be anything. */
  undo(playerId: string, payload: unknown, now: ServerTime): UndoResult {
    const side = this.#side(playerId);
    const { seq, refused } = this.#check(side, payload, now);
    if (refused !== null) return refused;
    if (!this.rules.undo) return this.#reject(side, "undoNotAllowed");

    const undone = undoLast(side.history);
    if (undone === null) return this.#reject(side, "nothingToUndo");
    side.penaltyMs += this.rules.undoPenaltyMs;
    this.#update(side, undone, now);
    this.settle(now);
    return { type: "accepted", message: { seq, ...current(side) } };
  }

  /**
   * When the match is decided if nobody plays on: neither player can change the result any more.
   * Null if that never happens by itself. Every move and undo can change this.
   */
  decidesAt(): ServerTime | null {
    const [a, b] = this.#sides.map((side) => this.#finishesAt(side)) as [
      ServerTime | null,
      ServerTime | null,
    ];
    return a === null || b === null ? null : Math.max(a, b);
  }

  /** Ends the match if it is decided by now. */
  settle(now: ServerTime): void {
    const decidesAt = this.decidesAt();
    if (decidesAt === null || now < decidesAt) return;
    const [a, b] = this.#sides;
    const order = compareAtTimeout(standing(a), standing(b));
    const winnerId = order === 0 ? null : (order < 0 ? a : b).info.playerId;
    const cleared = this.#sides.some((side) => isCleared(side.history.state));
    // An undo can move a player's clock past the end, so the match ends with it, not before it.
    const endedAt = Math.max(decidesAt, this.#lastActionAt);
    this.#end(winnerId, cleared ? "cleared" : "timeout", endedAt);
  }

  /**
   * The player quit or did not come back in time, so the opponent wins. A player who has cleared
   * the deal or used up their time may leave: their result stands.
   */
  forfeit(playerId: string, kind: "quit" | "disconnect", now: ServerTime): void {
    this.settle(now);
    if (this.#isFinished(this.#side(playerId), now)) return;
    this.#end(this.#opponent(playerId).info.playerId, "forfeit", now, { playerId, kind });
  }

  /** The server cannot go on with the match. Nobody wins or loses. */
  abort(now: ServerTime): void {
    this.#end(null, "aborted", now);
  }

  /** Everything this player may see, and nothing else. */
  snapshot(playerId: string): MatchSnapshot {
    const side = this.#side(playerId);
    return {
      matchId: this.matchId,
      mode: this.mode,
      format: this.format,
      series: null, // `Series` fills this in, here and in `endMessage`.
      rules: this.rules,
      you: side.info,
      opponents: [this.#opponent(playerId).info],
      progress: [this.progress(this.#opponent(playerId).info.playerId)],
      ...current(side),
      startsAt: this.startsAt,
      endsAt: this.endsAt,
      result: this.endMessage(),
    };
  }

  /** The result for both players, or null while the match is not decided. */
  endMessage(): MatchEndMessage | null {
    if (this.#result === null) return null;
    return {
      matchId: this.matchId,
      ...this.#result,
      series: null,
      standings: this.#sides.map(finalStanding),
      rating: null, // Only unrated friend matches exist so far.
    };
  }

  /**
   * What this player's opponent may know about them. The board is the last published one, so an
   * opponent who keeps asking for snapshots learns nothing about single moves.
   */
  progress(playerId: string): OpponentProgress {
    const side = this.#side(playerId);
    const { shownBoard, graceEndsAt } = side;
    return {
      playerId,
      board: shownBoard,
      connected: graceEndsAt === null,
      graceEndsAt,
      clearedAt: isCleared(side.history.state) ? side.foundationCountSince : null,
    };
  }

  /** Shows the opponent this player's board as it is now. False if that changes nothing. */
  publishBoard(playerId: string): boolean {
    const side = this.#side(playerId);
    const board = toBoardShape(side.history.state);
    if (JSON.stringify(board) === JSON.stringify(side.shownBoard)) return false;
    side.shownBoard = board;
    return true;
  }

  /** What `move` and `undo` have in common. */
  #check(side: Side, payload: unknown, now: ServerTime) {
    const seq = side.history.state.moveCount;
    const sent = typeof payload === "object" && payload !== null && "seq" in payload;
    if (!sent || payload.seq !== seq) return { seq, refused: { type: "ignored" } as const };

    // The timer that ends the match can fire a little late. The clock decides, not the timer.
    this.settle(now);
    if (this.#result !== null || now < this.startsAt) {
      return { seq, refused: this.#reject(side, "matchNotRunning") };
    }
    return { seq, refused: this.#isFinished(side, now) ? this.#reject(side, "finished") : null };
  }

  /**
   * From when on this player can no longer change the result: they cleared the deal, or their own
   * clock reached the time limit or the opponent's clearing time. Null if nothing stops them.
   */
  #finishesAt(side: Side): ServerTime | null {
    if (isCleared(side.history.state)) return side.foundationCountSince - side.penaltyMs;
    const opponent = this.#opponent(side.info.playerId);
    const limits: ServerTime[] = [];
    if (this.endsAt !== null) limits.push(this.endsAt);
    if (isCleared(opponent.history.state)) limits.push(opponent.foundationCountSince);
    return limits.length === 0 ? null : Math.min(...limits) - side.penaltyMs;
  }

  #isFinished(side: Side, now: ServerTime): boolean {
    const finishesAt = this.#finishesAt(side);
    return finishesAt !== null && now >= finishesAt;
  }

  #update(side: Side, history: GameHistory<GameState>, now: ServerTime): void {
    if (foundationCount(history.state) !== foundationCount(side.history.state)) {
      side.foundationCountSince = now + side.penaltyMs;
    }
    side.history = history;
    this.#lastActionAt = now;
  }

  #reject(side: Side, reason: MoveRejectedMessage["reason"]) {
    const seq = side.history.state.moveCount;
    return { type: "rejected", message: { seq, reason, ...current(side) } } as const;
  }

  #end(
    winnerId: string | null,
    reason: MatchResult["reason"],
    endedAt: ServerTime,
    forfeit: MatchResult["forfeit"] = null,
  ): void {
    this.#result ??= { winnerId, reason, forfeit, endedAt };
  }

  #side(playerId: string): Side {
    const side = this.#sides.find(({ info }) => info.playerId === playerId);
    if (side === undefined) throw new Error("Not a player in this match");
    return side;
  }

  #opponent(playerId: string): Side {
    const [a, b] = this.#sides;
    return this.#side(playerId) === a ? b : a;
  }
}

/** The player's own game, as they may see it. */
function current({ history, penaltyMs }: Side) {
  return { state: toVisibleState(history.state), undoCount: history.past.length, penaltyMs };
}

function standing(side: Side) {
  return {
    foundationCount: foundationCount(side.history.state),
    foundationCountSince: side.foundationCountSince,
  };
}

function finalStanding(side: Side): FinalStanding {
  const { foundationCount, foundationCountSince } = standing(side);
  return {
    playerId: side.info.playerId,
    foundationCount,
    foundationCountSince: foundationCount === 0 ? null : foundationCountSince,
    penaltyMs: side.penaltyMs,
    moveCount: side.history.state.moveCount,
  };
}
