import { MATCH_FORMATS, type MatchFormat } from "@solitaire-clash/shared";

export interface MatchConfig {
  /** For formats without a limit of their own (see `timeLimitFor`). Null means no time limit. */
  readonly timeLimitMs: number | null;
  /** How long a disconnected player may take to come back before they forfeit. */
  readonly reconnectGraceMs: number;
  /** Time between showing the deal and accepting the first move. */
  readonly startDelayMs: number;
  /** Time between the end of a game and showing the next deal, in formats with several games. */
  readonly seriesBreakMs: number;
  /** How long after the result of an unrated match the players can agree on a rematch. */
  readonly rematchWindowMs: number;
  /** How long an invite waits for the friend, and for a creator who lost the connection. */
  readonly inviteLifetimeMs: number;
  /** How often a player's progress is sent to the opponent. Faster gives away single moves. */
  readonly progressIntervalMs: number;
  /** A client that sends more than this is disconnected. Leaves room for a fast auto-complete. */
  readonly maxMessagesPerSecond: number;
  /** Who did not win and has fewer moves gets no reward. Moves that were undone do not count. */
  readonly minMovesWithoutWin: number;
  /**
   * How long a closed room waits until its matches are saved and paid. A stop of the server waits
   * for this too, so it must be clearly below `kill_timeout` in fly.toml.
   */
  readonly saveWaitMs: number;
  /**
   * How long after its end a match is still saved and paid if the database cannot be reached. After
   * that it is lost. This goes on when the room is closed, but not when the server stops.
   */
  readonly saveRetryMs: number;
  /** How long two players who are ready wait for their deal before the room gives up. */
  readonly dealWaitMs: number;
}

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  // Values decided by the owner (CLAUDE.md §16).
  timeLimitMs: 10 * 60_000,
  reconnectGraceMs: 30_000,
  startDelayMs: 3_000,
  seriesBreakMs: 10_000,
  rematchWindowMs: 60_000, // Placeholder
  inviteLifetimeMs: 10 * 60_000,
  progressIntervalMs: 1_000,
  maxMessagesPerSecond: 100,
  minMovesWithoutWin: 10, // CLAUDE.md §10
  saveWaitMs: 15_000,
  saveRetryMs: 5 * 60_000,
  dealWaitMs: 10_000,
};

/** The time limit of one game. Null means no time limit. */
export function timeLimitFor(format: MatchFormat, config: MatchConfig): number | null {
  return MATCH_FORMATS[format].timeLimitMs ?? config.timeLimitMs;
}

const ONE_DAY_IN_SECONDS = 24 * 60 * 60;

/** Reads the settings that can be changed without a new release, in seconds. */
export function readMatchConfig(env: Readonly<Record<string, string | undefined>>): MatchConfig {
  const milliseconds = (name: string, minimum: number): number | null => {
    const text = env[name];
    if (text === undefined || text === "") return null;
    const seconds = Number(text);
    if (!Number.isFinite(seconds) || seconds < minimum || seconds > ONE_DAY_IN_SECONDS) {
      throw new Error(`${name} must be from ${minimum} to ${ONE_DAY_IN_SECONDS} seconds`);
    }
    return Math.round(seconds * 1000);
  };
  const defaults = DEFAULT_MATCH_CONFIG;
  return {
    ...defaults,
    timeLimitMs: milliseconds("MATCH_TIME_LIMIT_SECONDS", 1) ?? defaults.timeLimitMs,
    reconnectGraceMs: milliseconds("RECONNECT_GRACE_SECONDS", 1) ?? defaults.reconnectGraceMs,
    startDelayMs: milliseconds("MATCH_START_DELAY_SECONDS", 0) ?? defaults.startDelayMs,
    rematchWindowMs: milliseconds("REMATCH_WINDOW_SECONDS", 1) ?? defaults.rematchWindowMs,
    inviteLifetimeMs: milliseconds("INVITE_LIFETIME_SECONDS", 1) ?? defaults.inviteLifetimeMs,
  };
}
