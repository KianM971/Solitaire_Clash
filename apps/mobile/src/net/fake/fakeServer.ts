/**
 * An in-process stand-in for the game server, so the match screen can be built before the real
 * server exists. It plays the server's role: it alone holds the full GameState, validates moves
 * with the shared engine and sends only what the contract allows.
 *
 * Nothing outside src/net/fake/ may import this file, except the one transport factory.
 */
import {
  applyMove,
  type ClientMessages,
  compareAtTimeout,
  createDeal,
  createGame,
  DEAL_TRANSFORMS,
  type DealTransform,
  type FinalStanding,
  foundationCount,
  type GameState,
  isCleared,
  isMove,
  MATCH_RULES,
  type MatchEndMessage,
  type MatchMode,
  type MatchSnapshot,
  type OpponentProgress,
  type PlayerInfo,
  type Seed,
  type ServerMessages,
  seedFromBytes,
  type TimeoutStanding,
  toBoardShape,
  toVisibleState,
} from "@solitaire-clash/shared";
import { type BotMemory, chooseBotMove } from "./bot.ts";

export interface FakeServerOptions {
  readonly mode: MatchMode;
  /** Random when not given. The fake server never sends it to the client. */
  readonly seed?: Seed;
  readonly transform?: DealTransform;
  /** Null for a match without a time limit. Real time controls are not decided yet (§16). */
  readonly timeLimitMs: number | null;
  /** Time between `joinQueue` and `matchFound`. */
  readonly matchmakingDelayMs: number;
  /** Time between `matchFound` and `startsAt`, for a countdown. */
  readonly startDelayMs: number;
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
  timeLimitMs: 5 * 60_000,
  matchmakingDelayMs: 800,
  startDelayMs: 3000,
  reconnectGraceMs: 15_000,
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

type Phase = "waiting" | "running" | "ended";

interface PlayerRecord {
  readonly info: PlayerInfo;
  state: GameState;
  connected: boolean;
  graceEndsAt: number | null;
  /** For the time-limit tie-break (CLAUDE.md §2.9). */
  standing: TimeoutStanding;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

export const HUMAN_ID = "player-you";
export const BOT_ID = "player-opponent";

export class FakeMatchServer {
  private readonly options: FakeServerOptions;
  private readonly sendToClient: SendToClient;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly botMemory: BotMemory = { idleRecycles: 0 };
  private readonly seed: Seed;
  private phase: Phase = "waiting";
  private matchId: string | null = null;
  private human: PlayerRecord | null = null;
  private bot: PlayerRecord | null = null;
  private startsAt = 0;
  private endsAt: number | null = null;
  private ending: MatchEndMessage | null = null;
  private rejectNext = false;
  private botTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: FakeServerOptions, sendToClient: SendToClient) {
    this.options = options;
    this.sendToClient = sendToClient;
    this.seed = options.seed ?? this.randomSeed();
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
        this.onMove(payload as ClientMessages["move"]);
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
    if (this.phase === "ended") return;
    human.graceEndsAt = this.now() + this.options.reconnectGraceMs;
    human.graceTimer = this.after(this.options.reconnectGraceMs, () => {
      human.graceTimer = null;
      this.endMatch(BOT_ID, "forfeit", { playerId: HUMAN_ID, kind: "disconnect" });
    });
  }

  clientReconnected(): void {
    const human = this.human;
    if (human === null || human.connected) return;
    human.connected = true;
    human.graceEndsAt = null;
    this.cancel(human.graceTimer);
    human.graceTimer = null;
  }

  /** Leaving on purpose. A quit counts as a loss (CLAUDE.md §2.9). */
  clientLeft(): void {
    if (this.phase !== "ended" && this.human !== null) {
      this.endMatch(BOT_ID, "forfeit", { playerId: HUMAN_ID, kind: "quit" });
    }
    this.dispose();
  }

  /**
   * A friend match: there is no queue, so no `joinQueue`. The simulated friend (the bot) joins
   * after `friendJoinsAfterMs`, then `matchFound` goes out as usual.
   */
  openFriendMatch(friendJoinsAfterMs: number): void {
    if (this.matchId !== null) return;
    this.openMatch(friendJoinsAfterMs);
  }

  // ---- Dev hooks ---------------------------------------------------------------------------

  rejectNextMove(): void {
    this.rejectNext = true;
  }

  forceTimeout(): void {
    if (this.phase === "running" || this.phase === "waiting") this.resolveTimeout();
  }

  dropOpponent(durationMs: number): void {
    const bot = this.bot;
    if (bot === null || !bot.connected || this.phase === "ended") return;
    bot.connected = false;
    bot.graceEndsAt = this.now() + this.options.reconnectGraceMs;
    this.cancel(this.botTimer);
    this.sendProgress();
    bot.graceTimer = this.after(this.options.reconnectGraceMs, () => {
      bot.graceTimer = null;
      this.endMatch(HUMAN_ID, "forfeit", { playerId: BOT_ID, kind: "disconnect" });
    });
    this.after(durationMs, () => {
      if (this.phase === "ended" || bot.connected) return;
      bot.connected = true;
      bot.graceEndsAt = null;
      this.cancel(bot.graceTimer);
      bot.graceTimer = null;
      this.sendProgress();
      this.scheduleBot();
    });
  }

  /** The human's full game, hidden cards included. Only for tests that check nothing leaks. */
  fullStateForTests(): GameState | null {
    return this.human?.state ?? null;
  }

  resultForTests(): MatchEndMessage | null {
    return this.ending;
  }

  seedForTests(): Seed {
    return this.seed;
  }

  dispose(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  // ---- Match flow --------------------------------------------------------------------------

  private onJoinQueue(): void {
    if (this.matchId !== null) return;
    this.openMatch(this.options.matchmakingDelayMs);
  }

  private openMatch(startAfterMs: number): void {
    this.matchId = `fake-${Math.floor(this.options.random() * 1e9).toString(36)}`;
    this.after(startAfterMs, () => this.startMatch());
  }

  private startMatch(): void {
    const transform =
      this.options.transform ??
      DEAL_TRANSFORMS[Math.floor(this.options.random() * DEAL_TRANSFORMS.length)];
    // Both players get the same deal and the same transform (CLAUDE.md §2.1, §14.2).
    const deal = createDeal(this.seed, transform);
    const rated = this.options.mode === "ranked" || this.options.mode === "bestOf3";
    const rating = rated ? this.options.fakeRating : null;
    this.startsAt = this.now() + this.options.startDelayMs;
    this.endsAt =
      this.options.timeLimitMs === null ? null : this.startsAt + this.options.timeLimitMs;

    const record = (info: PlayerInfo): PlayerRecord => ({
      info,
      state: createGame(deal),
      connected: true,
      graceEndsAt: null,
      standing: { foundationCount: 0, foundationCountSince: this.startsAt },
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
    this.after(this.startsAt - this.now(), () => {
      if (this.phase !== "waiting") return;
      this.phase = "running";
      this.scheduleBot();
    });
    if (this.endsAt !== null) {
      this.after(this.endsAt - this.now(), () => {
        if (this.phase !== "ended") this.resolveTimeout();
      });
    }
  }

  private onMove({ seq, move }: ClientMessages["move"]): void {
    const human = this.human;
    if (human === null) return;
    // Any other number is ignored, so moves sent after a rejected one, or twice, do nothing.
    if (seq !== human.state.moveCount) return;
    if (this.phase !== "running" || this.now() < this.startsAt) {
      this.reject(seq, "matchNotRunning");
      return;
    }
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
    const result = applyMove(human.state, move);
    if (!result.ok) {
      this.reject(seq, result.reason);
      return;
    }
    this.commit(human, result.state);
    this.sendToClient("moveAccepted", { seq, revealed: result.revealed });
    if (isCleared(human.state)) this.endMatch(HUMAN_ID, "cleared");
  }

  private onReconnect({ matchId }: ClientMessages["reconnect"]): void {
    if (matchId !== this.matchId || this.human === null) return;
    this.sendToClient("reconnect", this.snapshot());
  }

  private reject(seq: number, reason: ServerMessages["moveRejected"]["reason"]): void {
    const human = this.human;
    if (human === null) return;
    this.sendToClient("moveRejected", {
      seq,
      reason,
      state: toVisibleState(human.state),
      undoCount: 0,
      penaltyMs: 0,
    });
  }

  private commit(player: PlayerRecord, state: GameState): void {
    const count = foundationCount(state);
    if (count !== player.standing.foundationCount) {
      player.standing = { foundationCount: count, foundationCountSince: this.now() };
    }
    player.state = state;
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
    if (bot === null || this.phase !== "running" || !bot.connected) return;
    const move = chooseBotMove(toVisibleState(bot.state), this.botMemory);
    if (move === null) return; // Stuck: the clock decides.
    const result = applyMove(bot.state, move);
    if (!result.ok) return;
    this.commit(bot, result.state);
    this.sendProgress();
    if (isCleared(bot.state)) this.endMatch(BOT_ID, "cleared");
    else this.scheduleBot();
  }

  private sendProgress(): void {
    const bot = this.bot;
    if (bot === null) return;
    this.sendToClient("opponentProgress", progressOf(bot));
  }

  private resolveTimeout(): void {
    const human = this.human;
    const bot = this.bot;
    if (human === null || bot === null) return;
    const order = compareAtTimeout(human.standing, bot.standing);
    this.endMatch(order < 0 ? HUMAN_ID : order > 0 ? BOT_ID : null, "timeout");
  }

  private endMatch(
    winnerId: string | null,
    reason: MatchEndMessage["reason"],
    forfeit: MatchEndMessage["forfeit"] = null,
  ): void {
    if (this.phase === "ended" || this.matchId === null) return;
    this.phase = "ended";
    this.cancel(this.botTimer);
    for (const player of [this.human, this.bot]) {
      if (player !== null) this.cancel(player.graceTimer);
    }
    const before = this.human?.info.rating ?? null;
    const delta = winnerId === null ? 0 : winnerId === HUMAN_ID ? 12 : -12;
    const ending: MatchEndMessage = {
      matchId: this.matchId,
      winnerId,
      reason,
      forfeit,
      endedAt: this.now(),
      standings: [this.human, this.bot].flatMap((player) =>
        player === null ? [] : [standingOf(player)],
      ),
      rating: before === null ? null : { before, after: before + delta, placementMatchesLeft: 0 },
    };
    this.ending = ending;
    this.sendToClient("matchEnd", ending);
    // Display-only. Made-up balances: the real server's ledger decides these.
    this.sendToClient("economyEvent", {
      type: "rewardGranted",
      id: `${this.matchId}-reward`,
      createdAt: this.now(),
      reason: "matchPlayed",
      matchId: this.matchId,
      changes: [{ currency: "xp", amount: 10 }],
      items: [],
      balances: { coins: 0, gems: 0, xp: 10 },
    });
  }

  private snapshot(): MatchSnapshot {
    const human = this.human;
    const bot = this.bot;
    if (human === null || bot === null || this.matchId === null) {
      throw new Error("No match yet");
    }
    return {
      matchId: this.matchId,
      mode: this.options.mode,
      you: human.info,
      opponents: [bot.info],
      // The fake server cannot undo yet. The real one allows it in every mode.
      rules: { ...MATCH_RULES[this.options.mode], undo: false },
      progress: [progressOf(bot)],
      state: toVisibleState(human.state),
      undoCount: 0,
      penaltyMs: 0,
      startsAt: this.startsAt,
      endsAt: this.endsAt,
      result: this.ending,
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
  const { info, state, connected, graceEndsAt, standing } = player;
  return {
    playerId: info.playerId,
    board: toBoardShape(state),
    connected,
    graceEndsAt,
    clearedAt: isCleared(state) ? standing.foundationCountSince : null,
  };
}

function standingOf({ info, state, standing }: PlayerRecord): FinalStanding {
  const { foundationCount, foundationCountSince } = standing;
  return {
    playerId: info.playerId,
    foundationCount,
    foundationCountSince: foundationCount === 0 ? null : foundationCountSince,
    penaltyMs: 0,
    moveCount: state.moveCount,
  };
}
