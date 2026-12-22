/**
 * An in-process stand-in for the game server, so the match screen can be built before the real
 * server exists. It plays the server's role: it alone holds the full GameState, validates moves
 * with the shared engine and sends only what the contract allows.
 *
 * Nothing outside src/net/fake/ may import this file, except the one transport factory.
 */
import {
  addToHistory,
  applyMove,
  type ClientMessages,
  type Currency,
  compareAtTimeout,
  createDeal,
  createGame,
  DEAL_TRANSFORMS,
  type DealTransform,
  type FinalStanding,
  type Foundations,
  foundationCount,
  type GameHistory,
  type GameState,
  isCleared,
  isMove,
  KING,
  MATCH_FORMATS,
  MATCH_RULES,
  type MatchEndMessage,
  type MatchFormat,
  type MatchMode,
  type MatchSnapshot,
  type OpponentProgress,
  type PlayerInfo,
  type Seed,
  type SeriesState,
  type ServerMessages,
  SUITS,
  seedFromBytes,
  startHistory,
  TIERS,
  toBoardShape,
  toVisibleState,
  undoLast,
} from "@solitaire-clash/shared";
import type { DevRating } from "../transport.ts";
import { type BotMemory, chooseBotMove } from "./bot.ts";
import { matchReward } from "./rewards.ts";

export interface FakeServerOptions {
  readonly mode: MatchMode;
  readonly format: MatchFormat;
  /**
   * For the first game, random when not given. The other games of a series always get a random one.
   * The fake server never sends it to the client.
   */
  readonly seed?: Seed;
  readonly transform?: DealTransform;
  /**
   * For formats without a limit of their own. Null for a match without a time limit. Real time
   * controls are not decided yet (§16).
   */
  readonly timeLimitMs: number | null;
  /** Time between `joinQueue` and `matchFound`. */
  readonly matchmakingDelayMs: number;
  /** Time between `matchFound` and `startsAt`, for a countdown. */
  readonly startDelayMs: number;
  /** Time between the end of a game and `matchFound` for the next one, in a series. */
  readonly seriesBreakMs: number;
  /** How long a lost player has to come back before they forfeit. */
  readonly reconnectGraceMs: number;
  /** Added to Date.now() to get server time, so the client has a real clock offset to measure. */
  readonly serverClockOffsetMs: number;
  readonly bot: {
    readonly enabled: boolean;
    readonly displayName: string;
    readonly isGhost: boolean;
    /** Average time between the bot's moves. */
    readonly moveIntervalMs: number;
    readonly moveJitterMs: number;
  };
  /** Ratings for ranked matches. Made-up numbers: the real server computes Glicko-2. */
  readonly fakeRating: number;
  /** Used for jitter, ids, the seed and the transform. Replace in tests for repeatable runs. */
  readonly random: () => number;
}

export const DEFAULT_FAKE_SERVER_OPTIONS: FakeServerOptions = {
  mode: "ranked",
  format: "single",
  timeLimitMs: 5 * 60_000,
  matchmakingDelayMs: 800,
  startDelayMs: 3000,
  seriesBreakMs: 10_000,
  reconnectGraceMs: 30_000,
  serverClockOffsetMs: 4321,
  bot: {
    enabled: true,
    displayName: "Fake opponent",
    isGhost: false,
    moveIntervalMs: 2200,
    moveJitterMs: 1200,
  },
  fakeRating: 1500,
  random: Math.random,
};

export type SendToClient = <K extends keyof ServerMessages>(
  name: K,
  payload: ServerMessages[K],
) => void;

export const HUMAN_ID = "player-you";
export const BOT_ID = "player-opponent";

/** Of one game. */
type Phase = "waiting" | "running" | "ended";

interface PlayerRecord {
  readonly info: PlayerInfo;
  history: GameHistory<GameState>;
  /** When the foundation count last changed, on this player's clock (CLAUDE.md §2.9). */
  foundationCountSince: number;
  /** How far undos have moved this player's clock ahead of the server's. */
  penaltyMs: number;
  connected: boolean;
  graceEndsAt: number | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

export class FakeMatchServer {
  private readonly options: FakeServerOptions;
  private readonly sendToClient: SendToClient;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private botMemory: BotMemory = { idleRecycles: 0 };
  /** One for each game so far. The last one is the running game's. */
  private readonly seeds: Seed[] = [];
  private readonly matchIds: string[] = [];
  private phase: Phase = "waiting";
  /** Null until somebody asked for a match. */
  private seriesId: string | null = null;
  private human: PlayerRecord | null = null;
  private bot: PlayerRecord | null = null;
  private startsAt = 0;
  private endsAt: number | null = null;
  private ending: MatchEndMessage | null = null;
  private rejectNext = false;
  /** Games won, by player. */
  private readonly wins = { [HUMAN_ID]: 0, [BOT_ID]: 0 };
  /** The player's moves that were not undone, in all finished games together. */
  private keptMoves = 0;
  private nextGameAt: number | null = null;
  /** The break is over, but the next game may have to wait for someone. */
  private gameDue = false;
  private seriesResult: SeriesState["result"] = null;
  /** The player's own rating before this match. Null until the placement matches are done. */
  private rating: number | null;
  private placementMatchesLeft = 0;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private breakTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: FakeServerOptions, sendToClient: SendToClient) {
    this.options = options;
    this.sendToClient = sendToClient;
    this.rating = options.fakeRating;
  }

  now(): number {
    return Date.now() + this.options.serverClockOffsetMs;
  }

  // ---- Messages from the client ------------------------------------------------------------

  receive<K extends keyof ClientMessages>(name: K, payload: ClientMessages[K]): void {
    switch (name) {
      case "joinQueue":
        this.onJoinQueue();
        break;
      case "move":
        if (this.isForThisMatch(payload as ClientMessages["resign"]))
          this.onMove(payload as ClientMessages["move"]);
        break;
      case "undo":
        if (this.isForThisMatch(payload as ClientMessages["resign"]))
          this.onUndo(payload as ClientMessages["undo"]);
        break;
      case "resign":
        // Only the running game. Leaving loses the whole series.
        if (this.human !== null && this.isForThisMatch(payload as ClientMessages["resign"]))
          this.forfeit(this.human, "quit");
        break;
      case "clockSync":
        this.sendToClient("clockSync", {
          clientSentAt: (payload as ClientMessages["clockSync"]).clientSentAt,
          serverTime: this.now(),
        });
        break;
      case "reconnect":
        this.onReconnect(payload as ClientMessages["reconnect"]);
        break;
      case "powerUpUsed":
        // What power-ups do is not decided (§16), and ranked has none. The fake server ignores it.
        break;
    }
  }

  clientDisconnected(): void {
    const human = this.human;
    if (human === null || !human.connected) return;
    human.connected = false;
    if (this.isOver) return;
    human.graceEndsAt = this.now() + this.options.reconnectGraceMs;
    human.graceTimer = this.after(this.options.reconnectGraceMs, () => {
      human.graceTimer = null;
      this.leaveSeries(human, "disconnect");
    });
  }

  clientReconnected(): void {
    const human = this.human;
    if (human === null || human.connected) return;
    human.connected = true;
    human.graceEndsAt = null;
    this.cancel(human.graceTimer);
    human.graceTimer = null;
    // `matchFound` may have been lost, and without it the client cannot send `reconnect`.
    if (human.history.state.moveCount === 0) this.sendToClient("matchFound", this.snapshot());
    this.startDueGame();
  }

  /** Leaving on purpose. A quit counts as a loss (CLAUDE.md §2.9). */
  clientLeft(): void {
    if (this.human !== null) this.leaveSeries(this.human, "quit");
    this.dispose();
  }

  /**
   * A friend match: there is no queue, so no `joinQueue`. The simulated friend (the bot) joins
   * after `friendJoinsAfterMs`, then `matchFound` goes out as usual.
   */
  openFriendMatch(friendJoinsAfterMs: number): void {
    if (this.seriesId !== null) return;
    this.openMatch(friendJoinsAfterMs);
  }

  // ---- Dev hooks ---------------------------------------------------------------------------

  rejectNextMove(): void {
    this.rejectNext = true;
  }

  forceTimeout(): void {
    if (this.phase !== "ended") this.resolve();
  }

  /** Uses ratings with decimals, because real ones may have them. */
  setRating(rating: DevRating): void {
    const [, , gold, platinum] = TIERS;
    this.rating = null;
    this.placementMatchesLeft = 0;
    switch (rating) {
      case "placement":
        this.placementMatchesLeft = 4;
        break;
      case "lastPlacement":
        this.placementMatchesLeft = 1;
        break;
      case "beforePromotion":
        this.rating = platinum.minRating - 5.3;
        break;
      case "beforeDemotion":
        this.rating = gold.minRating + 5.3;
        break;
    }
  }

  /**
   * The opponent clears the deal now, but their clock is this far ahead, as if they had used undo.
   * The human can still win until their own clock gets there.
   */
  clearOpponent(leadMs: number): void {
    const bot = this.bot;
    if (bot === null || this.phase !== "running" || isCleared(bot.history.state)) return;
    this.cancel(this.botTimer);
    bot.penaltyMs += leadMs;
    const { state } = bot.history;
    this.commit(
      bot,
      addToHistory(bot.history, {
        ...state,
        tableau: state.tableau.map(() => ({ faceDown: [], faceUp: [] })),
        foundations: Object.fromEntries(SUITS.map((suit) => [suit, KING])) as Foundations,
        stock: [],
        waste: [],
        moveCount: state.moveCount + 1,
      }),
    );
    this.sendProgress();
    this.settle();
  }

  /** The opponent gives up the running game. */
  giveUpOpponent(): void {
    if (this.bot !== null) this.forfeit(this.bot, "quit");
  }

  /** The opponent leaves for good, which loses a whole series. */
  leaveOpponent(): void {
    if (this.bot !== null) this.leaveSeries(this.bot, "quit");
  }

  /** Ends the break between two games now. */
  endBreak(): void {
    if (this.nextGameAt === null || this.gameDue) return;
    this.cancel(this.breakTimer);
    this.gameDue = true;
    this.startDueGame();
  }

  /** As if the server had to shut down. Nobody wins or loses. */
  abort(): void {
    if (this.human === null || this.isOver) return;
    this.endSeries({ winnerId: null, reason: "aborted" }, () => this.endMatch(null, "aborted"));
  }

  dropOpponent(durationMs: number): void {
    const bot = this.bot;
    if (bot === null || !bot.connected || this.isOver) return;
    bot.connected = false;
    bot.graceEndsAt = this.now() + this.options.reconnectGraceMs;
    this.cancel(this.botTimer);
    this.sendProgress();
    bot.graceTimer = this.after(this.options.reconnectGraceMs, () => {
      bot.graceTimer = null;
      this.leaveSeries(bot, "disconnect");
    });
    this.after(durationMs, () => {
      if (this.isOver || bot.connected) return;
      bot.connected = true;
      bot.graceEndsAt = null;
      this.cancel(bot.graceTimer);
      bot.graceTimer = null;
      this.sendProgress();
      this.scheduleBot();
      this.startDueGame();
    });
  }

  /** The human's full game, hidden cards included. Only for tests that check nothing leaks. */
  fullStateForTests(): GameState | null {
    return this.human?.history.state ?? null;
  }

  resultForTests(): MatchEndMessage | null {
    return this.ending;
  }

  /** One for each game so far. */
  seedsForTests(): readonly Seed[] {
    return this.seeds;
  }

  dispose(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  // ---- Match flow --------------------------------------------------------------------------

  private onJoinQueue(): void {
    if (this.seriesId !== null) return;
    this.openMatch(this.options.matchmakingDelayMs);
  }

  private openMatch(startAfterMs: number): void {
    this.seriesId = `fake-${Math.floor(this.options.random() * 1e9).toString(36)}`;
    this.after(startAfterMs, () => this.startMatch());
  }

  private startMatch(): void {
    const transform =
      this.options.transform ??
      DEAL_TRANSFORMS[Math.floor(this.options.random() * DEAL_TRANSFORMS.length)];
    const seed = this.unusedSeed();
    this.seeds.push(seed);
    this.matchIds.push(`${this.seriesId}-${this.seeds.length}`);
    this.phase = "waiting";
    this.ending = null;
    this.nextGameAt = null;
    this.gameDue = false;
    this.botMemory = { idleRecycles: 0 };
    // Both players get the same deal and the same transform (CLAUDE.md §2.1, §14.2).
    const deal = createDeal(seed, transform);
    const rated = this.options.mode === "ranked" || this.options.mode === "bestOf3";
    const rating = rated ? this.options.fakeRating : null;
    this.startsAt = this.now() + this.options.startDelayMs;
    const timeLimitMs = MATCH_FORMATS[this.options.format].timeLimitMs ?? this.options.timeLimitMs;
    this.endsAt = timeLimitMs === null ? null : this.startsAt + timeLimitMs;

    const record = (info: PlayerInfo): PlayerRecord => ({
      info,
      history: startHistory(createGame(deal)),
      foundationCountSince: this.startsAt,
      penaltyMs: 0,
      connected: true,
      graceEndsAt: null,
      graceTimer: null,
    });
    this.human = record({
      playerId: HUMAN_ID,
      displayName: "You",
      rating,
      title: null,
      isGhost: false,
    });
    this.bot = record({
      playerId: BOT_ID,
      displayName: this.options.bot.displayName,
      rating,
      title: null,
      isGhost: this.options.bot.isGhost,
    });

    this.sendToClient("matchFound", this.snapshot());
    this.startTimer = this.after(this.startsAt - this.now(), () => {
      if (this.phase !== "waiting") return;
      this.phase = "running";
      this.scheduleBot();
    });
    this.settle();
  }

  /** False for a late message from an earlier game of the series. */
  private isForThisMatch({ matchId }: ClientMessages["resign"]): boolean {
    return matchId === undefined || matchId === this.matchIds.at(-1);
  }

  private onMove({ seq, move }: ClientMessages["move"]): void {
    const human = this.checkAction(seq);
    if (human === null) return;
    if (!isMove(move)) {
      this.reject(seq, "malformed");
      return;
    }
    if (this.rejectNext) {
      // Dev hook: pretend the server disagrees. Real reasons come from the engine.
      this.rejectNext = false;
      this.reject(seq, "doesNotFit");
      return;
    }
    const result = applyMove(human.history.state, move);
    if (!result.ok) {
      this.reject(seq, result.reason);
      return;
    }
    this.commit(human, addToHistory(human.history, result.state));
    this.sendToClient("moveAccepted", { seq, revealed: result.revealed });
    this.settle();
  }

  private onUndo({ seq }: ClientMessages["undo"]): void {
    const human = this.checkAction(seq);
    if (human === null) return;
    const rules = MATCH_RULES[this.options.mode];
    if (!rules.undo) {
      this.reject(seq, "undoNotAllowed");
      return;
    }
    const undone = this.rejectNext ? null : undoLast(human.history);
    this.rejectNext = false;
    if (undone === null) {
      this.reject(seq, "nothingToUndo");
      return;
    }
    human.penaltyMs += rules.undoPenaltyMs;
    this.commit(human, undone);
    this.sendToClient("undoAccepted", { seq, ...gameOf(human) });
    this.settle();
  }

  /** What `move` and `undo` have in common. Null if the message was ignored or rejected. */
  private checkAction(seq: number): PlayerRecord | null {
    const human = this.human;
    // Any other number is ignored, so messages sent after a rejected one, or twice, do nothing.
    if (human === null || seq !== human.history.state.moveCount) return null;
    this.settle();
    if (this.phase !== "running" || this.now() < this.startsAt) {
      this.reject(seq, "matchNotRunning");
      return null;
    }
    if (this.isFinished(human)) {
      this.reject(seq, "finished");
      return null;
    }
    return human;
  }

  private onReconnect({ matchId }: ClientMessages["reconnect"]): void {
    // A player who was away during a change of games only knows the id of an earlier one.
    if (!this.matchIds.includes(matchId) || this.human === null) return;
    this.sendToClient("reconnect", this.snapshot());
  }

  private reject(seq: number, reason: ServerMessages["moveRejected"]["reason"]): void {
    const human = this.human;
    if (human === null) return;
    this.sendToClient("moveRejected", {
      seq,
      reason,
      ...gameOf(human),
    });
  }

  private commit(player: PlayerRecord, history: GameHistory<GameState>): void {
    if (foundationCount(history.state) !== foundationCount(player.history.state)) {
      player.foundationCountSince = this.now() + player.penaltyMs;
    }
    player.history = history;
  }

  private scheduleBot(): void {
    const { bot: botOptions } = this.options;
    if (!botOptions.enabled || this.phase !== "running" || this.bot?.connected !== true) return;
    const delay =
      botOptions.moveIntervalMs + (this.options.random() * 2 - 1) * botOptions.moveJitterMs;
    this.cancel(this.botTimer);
    this.botTimer = this.after(Math.max(100, delay), () => {
      this.botTimer = null;
      this.botTurn();
    });
  }

  private botTurn(): void {
    const bot = this.bot;
    if (bot === null || this.phase !== "running" || !bot.connected || this.isFinished(bot)) return;
    const move = chooseBotMove(toVisibleState(bot.history.state), this.botMemory);
    if (move === null) return; // Stuck: the clock decides.
    const result = applyMove(bot.history.state, move);
    if (!result.ok) return;
    this.commit(bot, addToHistory(bot.history, result.state));
    this.sendProgress();
    if (isCleared(bot.history.state)) this.settle();
    else this.scheduleBot();
  }

  private sendProgress(): void {
    const bot = this.bot;
    if (bot === null) return;
    this.sendToClient("opponentProgress", progressOf(bot));
  }

  /**
   * From when on this player can no longer change the result: they cleared the deal, or their own
   * clock reached the time limit or the opponent's clearing time. Null if nothing stops them.
   */
  private finishesAt(player: PlayerRecord): number | null {
    if (isCleared(player.history.state)) return player.foundationCountSince - player.penaltyMs;
    const opponent = player === this.human ? this.bot : this.human;
    const limits: number[] = [];
    if (this.endsAt !== null) limits.push(this.endsAt);
    if (opponent !== null && isCleared(opponent.history.state)) {
      limits.push(opponent.foundationCountSince);
    }
    return limits.length === 0 ? null : Math.min(...limits) - player.penaltyMs;
  }

  private isFinished(player: PlayerRecord): boolean {
    const finishesAt = this.finishesAt(player);
    return finishesAt !== null && this.now() >= finishesAt;
  }

  /** Ends the match once neither player can change the result, or sets a timer for that moment. */
  private settle(): void {
    if (this.phase === "ended" || this.human === null || this.bot === null) return;
    this.cancel(this.settleTimer);
    this.settleTimer = null;
    const human = this.finishesAt(this.human);
    const bot = this.finishesAt(this.bot);
    if (human === null || bot === null) return;
    const wait = Math.max(human, bot) - this.now();
    if (wait <= 0) this.resolve();
    else this.settleTimer = this.after(wait, () => this.settle());
  }

  /** Ends the match and ranks the players as they stand. */
  private resolve(): void {
    if (this.human === null || this.bot === null) return;
    const order = compareAtTimeout(standingOf(this.human), standingOf(this.bot));
    const cleared = [this.human, this.bot].some((player) => isCleared(player.history.state));
    this.endMatch(
      order < 0 ? HUMAN_ID : order > 0 ? BOT_ID : null,
      cleared ? "cleared" : "timeout",
    );
  }

  /** A player who has cleared the deal or used up their time may leave: their result stands. */
  private forfeit(player: PlayerRecord, kind: "quit" | "disconnect"): void {
    this.settle();
    if (this.phase === "ended" || this.isFinished(player)) return;
    const { playerId } = player.info;
    this.endMatch(player === this.human ? BOT_ID : HUMAN_ID, "forfeit", { playerId, kind });
  }

  /**
   * The player left or did not come back. That loses the running game and the whole series. In a
   * format with one game, the result of the game is all that matters.
   */
  private leaveSeries(player: PlayerRecord, kind: "quit" | "disconnect"): void {
    this.settle(); // A game that was over before the player left still counts.
    if (this.isOver) return;
    const winnerId = player === this.human ? BOT_ID : HUMAN_ID;
    this.endSeries({ winnerId, reason: "forfeit" }, () => this.forfeit(player, kind));
  }

  /** Ends a series early, in the running game or between two games. */
  private endSeries(result: NonNullable<SeriesState["result"]>, endGame: () => void): void {
    if (this.hasSeveralGames) this.seriesResult ??= result;
    if (this.phase !== "ended") {
      endGame();
      return;
    }
    this.nextGameAt = null;
    this.gameDue = false;
    this.cancel(this.breakTimer);
    this.cancelGrace();
    const series = this.seriesState();
    if (series !== null) this.sendToClient("seriesUpdate", series);
    this.pay();
  }

  private endMatch(
    winnerId: string | null,
    reason: MatchEndMessage["reason"],
    forfeit: MatchEndMessage["forfeit"] = null,
  ): void {
    const { human, bot } = this;
    if (this.phase === "ended" || human === null || bot === null) return;
    this.phase = "ended";
    this.cancel(this.startTimer);
    this.cancel(this.botTimer);
    this.cancel(this.settleTimer);
    this.keptMoves += human.history.past.length;
    if (winnerId === HUMAN_ID || winnerId === BOT_ID) this.wins[winnerId]++;
    if (this.hasSeveralGames) this.seriesResult ??= this.resultByScore();
    const over = this.isOver;
    if (!over) this.nextGameAt = this.now() + this.options.seriesBreakMs;
    this.ending = {
      matchId: this.matchIds.at(-1) as string,
      series: this.seriesState(),
      winnerId,
      reason,
      forfeit,
      endedAt: this.now(),
      standings: [finalStandingOf(human), finalStandingOf(bot)],
      rating: MATCH_RULES[this.options.mode].rated ? this.rate(winnerId) : null,
    };
    this.sendToClient("matchEnd", this.ending);
    if (over) {
      this.cancelGrace();
      this.pay();
    } else {
      this.breakTimer = this.after(this.options.seriesBreakMs, () => this.endBreak());
    }
  }

  /** Starts the next game, or says how long it waits for whoever is disconnected. */
  private startDueGame(): void {
    if (!this.gameDue) return;
    const waitUntil = Math.max(this.human?.graceEndsAt ?? 0, this.bot?.graceEndsAt ?? 0);
    if (waitUntil === 0) {
      this.startMatch();
    } else if (waitUntil !== this.nextGameAt) {
      this.nextGameAt = waitUntil;
      const series = this.seriesState();
      if (series !== null) this.sendToClient("seriesUpdate", series);
    }
  }

  /** Once, when everything is over. */
  private pay(): void {
    const matchId = this.matchIds.at(-1);
    if (matchId === undefined || this.ending === null) return;
    // A ghost race runs on the phone, so it is never paid.
    if (this.options.bot.isGhost) return;
    const { reason, winnerId } = this.seriesResult ?? this.ending;
    if (reason === "aborted" || (reason === "forfeit" && winnerId !== HUMAN_ID)) return;
    const outcome = winnerId === null ? "draw" : winnerId === HUMAN_ID ? "win" : "loss";
    const changes = matchReward(this.options.format, outcome, this.keptMoves);
    if (changes.length === 0) return;
    const amount = (currency: Currency) =>
      changes.find((change) => change.currency === currency)?.amount ?? 0;
    this.sendToClient("economyEvent", {
      type: "rewardGranted",
      id: `${matchId}-reward`,
      createdAt: this.now(),
      reason: "matchPlayed",
      matchId,
      changes,
      items: [],
      // Made up: this server has no ledger.
      balances: { coins: amount("coins"), gems: amount("gems"), xp: amount("xp") },
    });
  }

  private get hasSeveralGames(): boolean {
    return MATCH_FORMATS[this.options.format].maxGames > 1;
  }

  /** The last game is over, and there is no other. */
  private get isOver(): boolean {
    return this.phase === "ended" && (!this.hasSeveralGames || this.seriesResult !== null);
  }

  /** Null if another game is needed. */
  private resultByScore(): SeriesState["result"] {
    const { winsNeeded, maxGames } = MATCH_FORMATS[this.options.format];
    const { [HUMAN_ID]: human, [BOT_ID]: bot } = this.wins;
    const winnerId = human === bot ? null : human > bot ? HUMAN_ID : BOT_ID;
    if (Math.max(human, bot) >= winsNeeded) return { winnerId, reason: "wins" };
    return this.matchIds.length === maxGames ? { winnerId, reason: "gamesPlayed" } : null;
  }

  private seriesState(): SeriesState | null {
    if (!this.hasSeveralGames || this.seriesId === null) return null;
    return {
      seriesId: this.seriesId,
      gameNumber: this.matchIds.length,
      wins: ([HUMAN_ID, BOT_ID] as const).map((playerId) => ({
        playerId,
        wins: this.wins[playerId],
      })),
      nextGameAt: this.nextGameAt,
      result: this.seriesResult,
    };
  }

  private cancelGrace(): void {
    for (const player of [this.human, this.bot]) this.cancel(player?.graceTimer ?? null);
  }

  private rate(winnerId: string | null): NonNullable<MatchEndMessage["rating"]> {
    const before = this.rating;
    const placementMatchesLeft = Math.max(0, this.placementMatchesLeft - 1);
    const delta = winnerId === null ? 0 : winnerId === HUMAN_ID ? 12 : -12;
    const after = placementMatchesLeft > 0 ? null : (before ?? this.options.fakeRating) + delta;
    return { before, after, placementMatchesLeft };
  }

  private snapshot(): MatchSnapshot {
    const human = this.human;
    const bot = this.bot;
    const matchId = this.matchIds.at(-1);
    if (human === null || bot === null || matchId === undefined) throw new Error("No match yet");
    const series = this.seriesState();
    return {
      matchId,
      mode: this.options.mode,
      format: this.options.format,
      series,
      you: human.info,
      opponents: [bot.info],
      rules: MATCH_RULES[this.options.mode],
      progress: [progressOf(bot)],
      ...gameOf(human),
      startsAt: this.startsAt,
      endsAt: this.endsAt,
      result: this.ending === null ? null : { ...this.ending, series },
    };
  }

  // ---- Helpers -----------------------------------------------------------------------------

  private after(ms: number, run: () => void): ReturnType<typeof setTimeout> {
    const timer = setTimeout(
      () => {
        this.timers.delete(timer);
        run();
      },
      Math.max(0, ms),
    );
    this.timers.add(timer);
    return timer;
  }

  private cancel(timer: ReturnType<typeof setTimeout> | null): void {
    if (timer === null) return;
    clearTimeout(timer);
    this.timers.delete(timer);
  }

  /** A series never repeats a deal. */
  private unusedSeed(): Seed {
    const { seed } = this.options;
    if (this.seeds.length === 0 && seed !== undefined) return seed;
    for (;;) {
      const random = this.randomSeed();
      if (!this.seeds.includes(random)) return random;
    }
  }

  private randomSeed(): Seed {
    // A fake server, so Math.random is fine. The real server uses a secure source and the pool.
    const bytes = new Uint8Array(32);
    for (let index = 0; index < bytes.length; index++) {
      bytes[index] = Math.floor(this.options.random() * 256);
    }
    return seedFromBytes(bytes);
  }
}

function progressOf(player: PlayerRecord): OpponentProgress {
  const { info, history, connected, graceEndsAt, foundationCountSince } = player;
  return {
    playerId: info.playerId,
    board: toBoardShape(history.state),
    connected,
    graceEndsAt,
    clearedAt: isCleared(history.state) ? foundationCountSince : null,
  };
}

/** The player's own game, as they may see it. */
function gameOf({ history, penaltyMs }: PlayerRecord) {
  return { state: toVisibleState(history.state), undoCount: history.past.length, penaltyMs };
}

function standingOf({ history, foundationCountSince }: PlayerRecord) {
  return { foundationCount: foundationCount(history.state), foundationCountSince };
}

function finalStandingOf(player: PlayerRecord): FinalStanding {
  const { foundationCount, foundationCountSince } = standingOf(player);
  return {
    playerId: player.info.playerId,
    foundationCount,
    foundationCountSince: foundationCount === 0 ? null : foundationCountSince,
    penaltyMs: player.penaltyMs,
    moveCount: player.history.state.moveCount,
  };
}
