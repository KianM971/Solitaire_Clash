/**
 * The client's side of a server match: what the match screen shows, built only from messages the
 * contract allows. It never holds a GameState or a seed, and it never decides an outcome.
 *
 * Pure TypeScript (no React Native), so it runs in Vitest. React reads it through `useStore`.
 */
import type {
  BalanceChange,
  ErrorReason,
  JoinQueueMessage,
  MatchEndMessage,
  MatchFormat,
  MatchMode,
  MatchRules,
  MatchSnapshot,
  Move,
  MoveRejectedMessage,
  OpponentProgress,
  PlayerInfo,
  SeriesState,
  ServerTime,
} from "@solitaire-clash/shared";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { ConnectionStatus, MatchTransport, TransportFailure } from "../../net/transport.ts";
import {
  fromServerState,
  type OptimisticState,
  type PlayOutcome,
  playMove,
  playUndo,
  receiveRejection,
  receiveReveal,
  receiveUndo,
  type SentAction,
  shownPenaltyMs,
  type UndoOutcome,
} from "./optimistic.ts";

export type MatchPhase = "idle" | "searching" | "playing" | "ended";
/** "aborted": the server had to stop the match, so there is no result. */
export type MatchOutcome = "win" | "loss" | "draw" | "aborted";

export interface MatchInfo {
  readonly matchId: string;
  readonly mode: MatchMode;
  /** What the host of a friend match chose, as the server says. */
  readonly format: MatchFormat;
  readonly rules: MatchRules;
  readonly you: PlayerInfo;
  readonly opponents: readonly PlayerInfo[];
  readonly startsAt: ServerTime;
  /** On the player's own clock: server time plus their penalty. */
  readonly endsAt: ServerTime | null;
}

export interface ClockEstimate {
  /** Add to local time to get server time. */
  readonly offsetMs: number;
  /** Null until the first `clockSync` answer. */
  readonly roundTripMs: number | null;
}

export interface Rejection {
  /** Grows with every rejection, so the UI can react to each one. */
  readonly id: number;
  readonly seq: number;
  readonly reason: MoveRejectedMessage["reason"];
}

/** What the server paid for this match. Without its balances: those belong to the account. */
export interface MatchReward {
  /** The ledger entry. */
  readonly id: string;
  readonly changes: readonly BalanceChange[];
}

/** A game of a series that is over. */
export interface SeriesGame {
  readonly gameNumber: number;
  readonly result: MatchEndMessage;
  readonly outcome: MatchOutcome;
}

export interface MatchState {
  readonly phase: MatchPhase;
  readonly connection: ConnectionStatus;
  /** Why the connection closed, if it closed without `leave()`. */
  readonly failure: TransportFailure | null;
  /** The last problem the server reported, for example that the invite expired. */
  readonly serverError: ErrorReason | null;
  /** A `reconnect` was sent and the snapshot has not arrived yet. */
  readonly restoring: boolean;
  readonly info: MatchInfo | null;
  readonly progress: readonly OpponentProgress[];
  readonly game: OptimisticState | null;
  /**
   * The server said this player's game is over (`finished`) while the opponent plays on. Only the
   * server decides this, so it is never worked out from the clock here.
   */
  readonly finished: boolean;
  readonly clock: ClockEstimate;
  readonly lastRejection: Rejection | null;
  /** The server's verdict, as sent. */
  readonly result: MatchEndMessage | null;
  /** The verdict from this player's side. Read from `result`, never worked out locally. */
  readonly outcome: MatchOutcome | null;
  /** They come after the result, or not at all: many matches pay nothing. */
  readonly rewards: readonly MatchReward[];
  /** The score as the server last sent it. Null unless the format has more than one game. */
  readonly series: SeriesState | null;
  /**
   * The games of this series whose result arrived, in order. One is missing if the connection was
   * lost when it ended and the next game had started by the time it was back: the server does not
   * send it again.
   */
  readonly seriesGames: readonly SeriesGame[];
}

export type MatchPlayResult = PlayOutcome | "notRunning";
export type MatchUndoResult = UndoOutcome | "notRunning";

export interface MatchClient {
  readonly store: StoreApi<MatchState>;
  findMatch(join: JoinQueueMessage): void;
  /**
   * Waits for `matchFound` without joining a queue: for friend matches, where the server starts
   * the match once both players are in.
   */
  waitForMatch(): void;
  /**
   * Plays a move and shows it at once. If it depends on a card that the server has not named yet,
   * it waits for the card, and then the first legal one of the move and its alternatives is played.
   */
  play(move: Move, alternatives?: readonly Move[]): MatchPlayResult;
  /** Takes back the last move, if the match's rules allow undo. */
  undo(): MatchUndoResult;
  /**
   * Gives up this game, and in a series only this game: the server answers with `matchEnd`. False if
   * it is not the running one (any more). `resign` names no game, so it must never be sent when the
   * server may be at another one already.
   */
  resign(matchId: string): boolean;
  /** Server time now, from the clock estimate. */
  serverNow(): ServerTime;
  /** The player's own clock: server time plus their undo penalties. */
  ownNow(): ServerTime;
  /** Leaves the match: a forfeit if it is still running. In a series that loses all of it. */
  leave(): void;
  /** Stops timers and listeners without leaving. */
  dispose(): void;
}

export interface MatchClientOptions {
  /** Local clock. Replace in tests. */
  readonly now?: () => number;
  /** For messages that are not shown: powerUpUsed, and economyEvents that do not pay this match. */
  readonly log?: (message: string, payload: unknown) => void;
}

/** Clock samples kept; the one with the shortest round trip wins. */
const CLOCK_SAMPLES = 5;
const CLOCK_BURST = [0, 300, 600];
const CLOCK_INTERVAL_MS = 10_000;

/** Everything that belongs to one game and must not show up in the next one of a series. */
const NEW_GAME = {
  finished: false,
  lastRejection: null,
  result: null,
  outcome: null,
  rewards: [],
} as const;

const INITIAL_STATE: MatchState = {
  phase: "idle",
  connection: "connected",
  failure: null,
  serverError: null,
  restoring: false,
  info: null,
  progress: [],
  game: null,
  clock: { offsetMs: 0, roundTripMs: null },
  series: null,
  seriesGames: [],
  ...NEW_GAME,
};

export function createMatchClient(
  transport: MatchTransport,
  options: MatchClientOptions = {},
): MatchClient {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((message, payload) => console.log(`[match] ${message}`, payload));
  const store = createStore<MatchState>(() => ({
    ...INITIAL_STATE,
    connection: transport.status,
    failure: transport.failure,
  }));
  const get = store.getState;
  const set = store.setState;

  let join: JoinQueueMessage | null = null;
  let clockSamples: { offsetMs: number; roundTripMs: number }[] = [];
  let clockTimers: ReturnType<typeof setTimeout>[] = [];
  let clockInterval: ReturnType<typeof setInterval> | null = null;

  const serverNow = () => now() + get().clock.offsetMs;

  const syncClock = () => transport.send("clockSync", { clientSentAt: now() });

  const startClockSync = () => {
    stopClockSync();
    clockTimers = CLOCK_BURST.map((delay) => setTimeout(syncClock, delay));
    clockInterval = setInterval(syncClock, CLOCK_INTERVAL_MS);
  };

  const stopClockSync = () => {
    for (const timer of clockTimers) clearTimeout(timer);
    clockTimers = [];
    if (clockInterval !== null) clearInterval(clockInterval);
    clockInterval = null;
  };

  const penaltyMs = () => {
    const { game, info } = get();
    return game === null || info === null ? 0 : shownPenaltyMs(game, info.rules.undoPenaltyMs);
  };

  const sendActions = (messages: readonly SentAction[]) => {
    for (const message of messages) {
      if ("move" in message) transport.send("move", message);
      else transport.send("undo", message);
    }
  };

  /** The game, if the player may act on it now. */
  const runningGame = (): OptimisticState | null => {
    const { phase, connection, restoring, finished, game, info } = get();
    if (phase !== "playing" || connection !== "connected" || restoring || finished) return null;
    return info === null || serverNow() < info.startsAt ? null : game;
  };

  const requestSnapshot = () => {
    const info = get().info;
    if (info === null) return;
    set({ restoring: true });
    transport.send("reconnect", { matchId: info.matchId });
  };

  /** `restoring`: whether the answer to our own `reconnect` is still to come. */
  const applySnapshot = (snapshot: MatchSnapshot, restoring = false) => {
    const { info, phase, game, series, seriesGames } = get();
    if (isBefore(snapshot.series, series)) {
      set({ restoring });
      return;
    }
    const sameMatch = info?.matchId === snapshot.matchId;
    if (sameMatch && phase === "ended") {
      // The result stays, but the series may have gone on, and the opponent may be away.
      set({ restoring, series: snapshot.series, progress: snapshot.progress });
      return;
    }
    set({
      ...(sameMatch ? {} : NEW_GAME),
      phase: "playing",
      restoring,
      info: {
        matchId: snapshot.matchId,
        mode: snapshot.mode,
        format: snapshot.format,
        rules: snapshot.rules,
        you: snapshot.you,
        opponents: snapshot.opponents,
        startsAt: snapshot.startsAt,
        endsAt: snapshot.endsAt,
      },
      progress: snapshot.progress,
      game: fromServerState(snapshot, sameMatch ? game?.viewKeys : undefined),
      series: snapshot.series,
      seriesGames: snapshot.series?.seriesId === series?.seriesId ? seriesGames : [],
    });
    startClockSync();
    // The match ended while we were away.
    if (snapshot.result !== null) endMatch(snapshot.result);
  };

  const endMatch = (message: MatchEndMessage) => {
    const { info, seriesGames } = get();
    if (info === null || message.matchId !== info.matchId) return;
    stopClockSync();
    const outcome = outcomeFor(info.you.playerId, message);
    const { series } = message;
    set({
      phase: "ended",
      restoring: false,
      result: message,
      outcome,
      series,
      seriesGames:
        series === null
          ? []
          : [
              ...seriesGames.filter((game) => game.gameNumber !== series.gameNumber),
              { gameNumber: series.gameNumber, result: message, outcome },
            ],
    });
  };

  const unsubscribers = [
    transport.onMessage("matchFound", (snapshot) => {
      // After a reconnect the server may repeat this by itself. We asked for a snapshot of our own
      // then, and playing on from this one would be undone by it.
      // It can also be the next game of a series, which started while we were away.
      const { info, restoring } = get();
      if (info?.matchId !== snapshot.matchId) applySnapshot(snapshot, restoring);
    }),
    transport.onMessage("reconnect", (snapshot) => applySnapshot(snapshot)),

    transport.onMessage("moveAccepted", (message) => {
      const game = get().game;
      if (game === null) return;
      const step = receiveReveal(game, message);
      if (step.outcome === "desync") {
        requestSnapshot();
        return;
      }
      set({ game: step.state });
      sendActions(step.send);
    }),

    transport.onMessage("undoAccepted", (message) => {
      const game = get().game;
      if (game === null) return;
      const step = receiveUndo(game, message);
      set({ game: step.state });
      sendActions(step.send);
    }),

    transport.onMessage("moveRejected", (message) => {
      const game = get().game;
      if (game === null) return;
      const step = receiveRejection(game, message);
      if (step.outcome === "ignored") return;
      if (get().phase === "ended") {
        // Played just as the match ended. The result says enough, so there is no notice.
        set({ game: step.state });
        return;
      }
      set({
        game: step.state,
        finished: get().finished || message.reason === "finished",
        lastRejection: {
          id: (get().lastRejection?.id ?? 0) + 1,
          seq: message.seq,
          reason: message.reason,
        },
      });
    }),

    transport.onMessage("opponentProgress", (message) => {
      const others = get().progress.filter((entry) => entry.playerId !== message.playerId);
      set({ progress: [...others, message] });
    }),

    transport.onMessage("clockSync", ({ clientSentAt, serverTime }) => {
      const receivedAt = now();
      const roundTripMs = receivedAt - clientSentAt;
      if (roundTripMs < 0) return;
      // The server read its clock about halfway through the round trip.
      const offsetMs = serverTime + roundTripMs / 2 - receivedAt;
      clockSamples = [...clockSamples, { offsetMs, roundTripMs }].slice(-CLOCK_SAMPLES);
      const best = clockSamples.reduce((a, b) => (b.roundTripMs < a.roundTripMs ? b : a));
      set({ clock: { offsetMs: best.offsetMs, roundTripMs: best.roundTripMs } });
    }),

    transport.onMessage("matchEnd", endMatch),

    transport.onMessage("seriesUpdate", (series) => {
      const known = get().series;
      if (series.seriesId === known?.seriesId && !isBefore(series, known)) set({ series });
    }),

    // If it is fatal, the server closes the room right after.
    transport.onMessage("error", ({ reason }) => set({ serverError: reason })),

    // Power-ups do nothing yet (§16).
    transport.onMessage("powerUpUsed", (message) => log("powerUpUsed", message)),

    transport.onMessage("economyEvent", (event) => {
      const { info, rewards } = get();
      if (event.type !== "rewardGranted" || info === null || event.matchId !== info.matchId) {
        log("economyEvent", event);
        return;
      }
      if (rewards.some(({ id }) => id === event.id)) return;
      set({ rewards: [...rewards, { id: event.id, changes: event.changes }] });
    }),

    transport.onStatusChange((status) => {
      const was = get().connection;
      set({ connection: status, failure: transport.failure });
      // Messages sent while connecting or reconnecting were lost: send again what still matters.
      if (status !== "connected" || was === "connected") return;
      const { phase } = get();
      if (phase === "playing" || phase === "ended") requestSnapshot();
      else if (phase === "searching") {
        if (join !== null) transport.send("joinQueue", join);
        startClockSync();
      }
    }),
  ];

  const dispose = () => {
    stopClockSync();
    for (const unsubscribe of unsubscribers) unsubscribe();
  };

  return {
    store,
    serverNow,
    ownNow: () => serverNow() + penaltyMs(),
    findMatch(message) {
      if (get().phase !== "idle") return;
      join = message;
      set({ phase: "searching" });
      transport.send("joinQueue", message);
      startClockSync();
    },
    waitForMatch() {
      if (get().phase !== "idle") return;
      set({ phase: "searching" });
      startClockSync();
    },
    play(move, alternatives = []) {
      const game = runningGame();
      if (game === null) return "notRunning";
      const step = playMove(game, [move, ...alternatives]);
      set({ game: step.state });
      sendActions(step.send);
      return step.outcome;
    },
    undo() {
      const game = runningGame();
      if (game === null || get().info?.rules.undo !== true) return "notRunning";
      const step = playUndo(game);
      set({ game: step.state });
      sendActions(step.send);
      return step.outcome;
    },
    resign(matchId) {
      const { phase, connection, restoring, info } = get();
      if (phase !== "playing" || connection !== "connected" || restoring) return false;
      if (info?.matchId !== matchId) return false;
      transport.send("resign", {});
      return true;
    },
    leave() {
      dispose();
      transport.leave();
    },
    dispose,
  };
}

/** Whether `next` is of an earlier game of the same series than what we know already. */
function isBefore(next: SeriesState | null, known: SeriesState | null): boolean {
  return next?.seriesId === known?.seriesId && (next?.gameNumber ?? 0) < (known?.gameNumber ?? 0);
}

function outcomeFor(you: string, { reason, winnerId }: MatchEndMessage): MatchOutcome {
  if (reason === "aborted") return "aborted";
  if (winnerId === null) return "draw";
  return winnerId === you ? "win" : "loss";
}
