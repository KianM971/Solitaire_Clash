import { ErrorCode, logger, ServerError } from "@colyseus/core";
import type {
  DealTransform,
  ErrorReason,
  MatchEndMessage,
  MatchFormat,
  MatchMode,
  Move,
  Seed,
  SeriesState,
  ServerTime,
} from "@solitaire-clash/shared";
import type { Economy } from "../economy/index.ts";

/** Everything the rooms need from outside. Each part has a real version and a dev-only one. */
export interface MatchServices {
  readonly deals: DealSource;
  readonly authenticate: Authenticate;
  readonly store: MatchStore;
  readonly economy: Economy;
}

export interface Deal {
  readonly dealId: string;
  /** Secret: never send or log it. */
  readonly seed: Seed;
}

export interface DealSource {
  /**
   * Picks a verified-solvable deal from the pool for one match, and counts its use. Never picks one
   * of `excludedDealIds`, and rejects if no other deal is left.
   */
  take(excludedDealIds: readonly string[]): Promise<Deal>;
}

export interface PlayerIdentity {
  readonly playerId: string;
  readonly displayName: string;
  /** For example "Grandmaster". */
  readonly title: string | null;
}

/** Checks the login token a client sent. Null means the token is not valid. */
export type Authenticate = (token: string) => Promise<PlayerIdentity | null>;

/** The login check of a room, for its `onAuth`. Refuses the client unless the token is valid. */
export async function checkLogin(
  authenticate: Authenticate,
  token: string | undefined,
): Promise<PlayerIdentity> {
  let identity: PlayerIdentity | null = null;
  try {
    if (token !== undefined) identity = await authenticate(token);
  } catch (error) {
    logger.error("Login check failed", error);
  }
  if (identity === null) {
    throw new ServerError(ErrorCode.AUTH_FAILED, "unauthorized" satisfies ErrorReason);
  }
  return identity;
}

export interface MatchStartRecord {
  readonly matchId: string;
  readonly mode: MatchMode;
  readonly format: MatchFormat;
  /** Null if the format has only one game. The same goes for `gameNumber`. */
  readonly seriesId: string | null;
  /** Starts at 1. */
  readonly gameNumber: number | null;
  /** In the order of their seats, which is the same in every game of a series. */
  readonly playerIds: readonly string[];
  readonly dealId: string;
  readonly transform: DealTransform;
  readonly startsAt: ServerTime;
  readonly endsAt: ServerTime | null;
}

export interface MoveRecord {
  readonly matchId: string;
  readonly playerId: string;
  readonly seq: number;
  /** An undo is stored too, so that the whole game can be played back from the moves. */
  readonly move: Move | { readonly type: "undo" };
  /** When the server accepted the move. */
  readonly playedAt: ServerTime;
}

export interface MatchEndRecord {
  readonly matchId: string;
  readonly winnerId: string | null;
  readonly reason: Exclude<MatchEndMessage["reason"], "aborted">;
  readonly endedAt: ServerTime;
}

/** Only for formats with several games. */
export interface SeriesEndRecord {
  readonly seriesId: string;
  /** Null after a draw. */
  readonly winnerId: string | null;
  readonly reason: Exclude<NonNullable<SeriesState["result"]>["reason"], "aborted">;
  readonly endedAt: ServerTime;
}

/**
 * Keeps the history of matches. A match calls these one at a time and in order. A series begins
 * with the `matchStarted` of its first game and ends with `seriesEnded`, after the `matchEnded` of
 * its last one. A match or series that the server itself interrupts, for example by restarting,
 * gets no `matchEnded` or `seriesEnded`.
 *
 * A lost connection rejects with an error that `isTemporary` recognizes. Every call can then be
 * repeated with the same record, also if it was saved and only the answer got lost. Another record
 * for the same match, move or series is an error.
 */
export interface MatchStore {
  matchStarted(record: MatchStartRecord): Promise<void>;
  moveAccepted(record: MoveRecord): Promise<void>;
  matchEnded(record: MatchEndRecord): Promise<void>;
  seriesEnded(record: SeriesEndRecord): Promise<void>;
  /** Nothing more follows for these matches and series, whether they were saved or not. */
  forget(ids: readonly string[]): void;
}

/** For tests and development: everything is lost when the server stops. */
export class MemoryMatchStore implements MatchStore {
  readonly starts: MatchStartRecord[] = [];
  readonly moves: MoveRecord[] = [];
  readonly ends: MatchEndRecord[] = [];
  readonly seriesEnds: SeriesEndRecord[] = [];

  async matchStarted(record: MatchStartRecord): Promise<void> {
    this.starts.push(record);
  }

  async moveAccepted(record: MoveRecord): Promise<void> {
    this.moves.push(record);
  }

  async matchEnded(record: MatchEndRecord): Promise<void> {
    this.ends.push(record);
  }

  async seriesEnded(record: SeriesEndRecord): Promise<void> {
    this.seriesEnds.push(record);
  }

  forget(): void {}
}

/** Throws unless every service is there, so the server never runs with a part missing. */
export function requireServices(services: Partial<MatchServices>): MatchServices {
  const { deals, authenticate, store, economy } = services;
  if (
    deals === undefined ||
    authenticate === undefined ||
    store === undefined ||
    economy === undefined
  ) {
    const missing = Object.entries({ deals, authenticate, store, economy })
      .filter(([, service]) => service === undefined)
      .map(([name]) => name);
    throw new Error(`Refusing to start, not connected yet: ${missing.join(", ")}`);
  }
  return { deals, authenticate, store, economy };
}
