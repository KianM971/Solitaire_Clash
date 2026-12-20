import {
  applyMove,
  type Card,
  type CardRevealedMessage,
  compareAtTimeout,
  createGame,
  foundationCount,
  type GameState,
  isCleared,
  type MatchEndMessage,
  type MatchMode,
  type MatchSnapshot,
  type Move,
  type MoveRejectedMessage,
  type OpponentProgress,
  type PlayerInfo,
  type ServerTime,
  toBoardShape,
  toVisibleState,
} from "@solitaire-clash/shared";

export interface MatchOptions {
  readonly matchId: string;
  readonly mode: MatchMode;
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
}

export type PlayResult =
  | { readonly type: "ignored" }
  | { readonly type: "rejected"; readonly message: MoveRejectedMessage }
  | {
      readonly type: "accepted";
      readonly seq: number;
      readonly move: Move;
      /** Null if the move turned no cards over. */
      readonly revealed: CardRevealedMessage | null;
    };

interface Side {
  readonly info: PlayerInfo;
  game: GameState;
  /** When the number of cards on the foundations last changed. */
  foundationCountSince: ServerTime;
  connected: boolean;
}

/** One match: both games, the clock and the result. Knows nothing about the network. */
export class Match {
  readonly matchId: string;
  readonly mode: MatchMode;
  readonly startsAt: ServerTime;
  readonly endsAt: ServerTime | null;
  readonly #sides: readonly [Side, Side];
  #result: MatchResult | null = null;

  constructor(options: MatchOptions) {
    this.matchId = options.matchId;
    this.mode = options.mode;
    this.startsAt = options.startsAt;
    this.endsAt = options.endsAt;
    const createSide = (info: PlayerInfo): Side => ({
      info,
      game: createGame(options.deck),
      foundationCountSince: options.startsAt,
      connected: true,
    });
    this.#sides = [createSide(options.players[0]), createSide(options.players[1])];
  }

  /** Null while the match is not decided. Never changes once set. */
  get result(): MatchResult | null {
    return this.#result;
  }

  moveCount(playerId: string): number {
    return this.#side(playerId).game.moveCount;
  }

  setConnected(playerId: string, connected: boolean): void {
    this.#side(playerId).connected = connected;
  }

  /** Handles a `move` message. `payload` is untrusted: it can be anything. */
  play(playerId: string, payload: unknown, now: ServerTime): PlayResult {
    const side = this.#side(playerId);
    const seq = side.game.moveCount;
    const message = (typeof payload === "object" && payload !== null ? payload : {}) as {
      readonly [field in "seq" | "move"]?: unknown;
    };
    if (message.seq !== seq) return { type: "ignored" };

    // The timer that ends the match can fire a little late. The clock decides, not the timer.
    if (this.endsAt !== null && now >= this.endsAt) this.timeOut();
    if (this.#result !== null || now < this.startsAt) {
      return this.#reject(side, seq, "matchNotRunning");
    }

    // applyMove checks the shape of the move too, and answers "malformed".
    const move = message.move as Move;
    const played = applyMove(side.game, move);
    if (!played.ok) return this.#reject(side, seq, played.reason);

    if (foundationCount(played.state) !== foundationCount(side.game)) {
      side.foundationCountSince = now;
    }
    side.game = played.state;
    if (isCleared(side.game)) this.#end(playerId, "cleared");
    return {
      type: "accepted",
      seq,
      move,
      revealed: played.revealed.length > 0 ? { seq, cards: played.revealed } : null,
    };
  }

  /** The time limit ran out: compares both players and ends the match. */
  timeOut(): void {
    const [a, b] = this.#sides;
    const order = compareAtTimeout(standing(a), standing(b));
    this.#end(order === 0 ? null : (order < 0 ? a : b).info.playerId, "timeout");
  }

  /** The player quit or did not come back in time, so the opponent wins. */
  forfeit(playerId: string): void {
    this.#end(this.#opponent(playerId).info.playerId, "forfeit");
  }

  /** Everything this player may see, and nothing else. */
  snapshot(playerId: string): MatchSnapshot {
    const side = this.#side(playerId);
    return {
      matchId: this.matchId,
      mode: this.mode,
      you: side.info,
      opponents: [this.#opponent(playerId).info],
      progress: [this.progress(this.#opponent(playerId).info.playerId)],
      state: toVisibleState(side.game),
      startsAt: this.startsAt,
      endsAt: this.endsAt,
    };
  }

  /** What this player's opponent may know about them. */
  progress(playerId: string): OpponentProgress {
    const side = this.#side(playerId);
    return { playerId, board: toBoardShape(side.game), connected: side.connected };
  }

  #reject(side: Side, seq: number, reason: MoveRejectedMessage["reason"]): PlayResult {
    return { type: "rejected", message: { seq, reason, state: toVisibleState(side.game) } };
  }

  #end(winnerId: string | null, reason: MatchResult["reason"]): void {
    this.#result ??= { winnerId, reason };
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

function standing(side: Side) {
  return {
    foundationCount: foundationCount(side.game),
    foundationCountSince: side.foundationCountSince,
  };
}
