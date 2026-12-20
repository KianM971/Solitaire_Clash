export interface MatchConfig {
  /** Null means no time limit. */
  readonly timeLimitMs: number | null;
  /** How long a disconnected player may take to come back before they forfeit. */
  readonly reconnectGraceMs: number;
  /** Time between showing the deal and accepting the first move. */
  readonly startDelayMs: number;
  /** How long an invite waits for the friend, and for a creator who lost the connection. */
  readonly inviteLifetimeMs: number;
  /** A client that sends more than this is disconnected. Leaves room for a fast auto-complete. */
  readonly maxMessagesPerSecond: number;
}

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  timeLimitMs: null,
  // PLACEHOLDER values: the owner has not decided these three yet.
  reconnectGraceMs: 30_000,
  startDelayMs: 3_000,
  inviteLifetimeMs: 10 * 60_000,
  maxMessagesPerSecond: 100,
};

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
    inviteLifetimeMs: milliseconds("INVITE_LIFETIME_SECONDS", 1) ?? defaults.inviteLifetimeMs,
  };
}
