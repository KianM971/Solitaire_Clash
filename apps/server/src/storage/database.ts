/** How the stores in this folder talk to the database: safe errors, and transactions that repeat. */
import { type Database, DrizzleQueryError } from "@solitaire-clash/db";
import { EconomyError } from "../economy/index.ts";

/** After this many lost races in a row something else is wrong. */
const MAX_ATTEMPTS = 10;
const SERIALIZATION_FAILURE = "40001";
const DEADLOCK = "40P01";
const UNIQUE_VIOLATION = "23505";

/** From the driver and from Node: the database cannot be reached, or the connection broke. */
const CONNECTION_CODES = [
  "CONNECTION_CLOSED",
  "CONNECTION_DESTROYED",
  "QUERY_TIMEOUT",
  "CONNECT_TIMEOUT",
  "ECONNREFUSED",
  "ECONNRESET",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "EHOSTDOWN",
  "ENETUNREACH",
  "ENETDOWN",
  "ENOTFOUND",
  "EAI_AGAIN",
];
/** From Postgres: connection problems, a restart, and too many connections. */
const CONNECTION_STATES = /^(08...|57P0[123]|53300)$/;

/**
 * A problem with the database that is safe to log. The errors of Drizzle and the driver are not:
 * they quote the query with its values and the row it was about, and a value can be a seed. So this
 * one holds nothing else, and deliberately has no `cause`.
 */
export class StorageError extends Error {
  /** Postgres' error code, or the driver's when there is no connection. */
  readonly code: string | null;
  /** The rule of the schema that was broken. */
  readonly constraint: string | null;
  /** The connection failed, so trying again can help. See `isTemporary` in the economy. */
  readonly isTemporary: boolean;

  constructor(code: string | null, constraint: string | null, isPoolerProblem = false) {
    super(
      `The database query failed (${[code ?? "unknown", constraint].filter(Boolean).join(", ")})`,
    );
    this.name = "StorageError";
    this.code = code;
    this.constraint = constraint;
    this.isTemporary =
      isPoolerProblem ||
      (code !== null && (CONNECTION_CODES.includes(code) || CONNECTION_STATES.test(code)));
  }
}

/** Runs queries outside of a transaction. Database problems reject with a `StorageError`. */
export async function safely<T>(query: () => PromiseLike<T>): Promise<T> {
  try {
    return await query();
  } catch (error) {
    throw toSafeError(error);
  }
}

/**
 * Runs `work` in a serializable transaction, and again if it lost against a simultaneous one. So
 * `work` must have no effects outside of `tx`. Its own errors undo everything and are passed on as
 * they are, without another attempt. A lost connection is not tried again here either, because only
 * the caller knows how long it can wait.
 *
 * `raceConstraints` are unique constraints that break only if another transaction was faster.
 */
export async function inTransaction<T>(
  db: Database,
  work: (tx: Database) => Promise<T>,
  raceConstraints: readonly string[] = [],
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work, { isolationLevel: "serializable" });
    } catch (error) {
      const safe = toSafeError(error);
      if (attempt === MAX_ATTEMPTS || !isLostRace(safe, raceConstraints)) throw safe;
    }
    await pause(attempt);
  }
}

function isLostRace(error: unknown, raceConstraints: readonly string[]): boolean {
  if (!(error instanceof StorageError)) return false;
  const { code, constraint } = error;
  if (code === UNIQUE_VIOLATION) return raceConstraints.includes(constraint ?? "");
  return code === SERIALIZATION_FAILURE || code === DEADLOCK;
}

/** Up to 5 ms at first and up to 200 ms later, at random, so that rivals do not meet again. */
function pause(attempt: number): Promise<void> {
  const limit = Math.min(5 * 2 ** (attempt - 1), 200);
  return new Promise((resolve) => setTimeout(resolve, Math.random() * limit));
}

/** Errors that are not from the database stay as they are. */
function toSafeError(error: unknown): unknown {
  // A failed query comes from Drizzle with the driver's error inside, a failed commit without.
  const isQueryError = error instanceof DrizzleQueryError;
  const source = isQueryError ? error.cause : error;
  const fields = typeof source === "object" && source !== null ? source : {};
  // Everything from Postgres, the driver and Node has a code, and can name the server.
  if (!isQueryError && (error instanceof EconomyError || !("code" in fields))) return error;
  const code = textIn(fields, "code");
  return new StorageError(
    code,
    // postgres.js and PGlite name the constraint differently.
    textIn(fields, "constraint_name") ?? textIn(fields, "constraint"),
    // Supabase's pooler has no code of its own for "too many connections".
    code === "XX000" && textIn(fields, "severity") === "FATAL",
  );
}

function textIn(fields: object, name: string): string | null {
  const value: unknown = (fields as Record<string, unknown>)[name];
  return typeof value === "string" ? value : null;
}
