import { logger } from "@colyseus/core";
import { and, countPendingMigrations, type Database, deals, eq } from "@solitaire-clash/db";
import { withRetries } from "../match/retry.ts";
import { safely } from "./database.ts";

/** A short outage is over by then. After it the server stops, and Fly starts it again. */
const DATABASE_WAIT_MS = 60_000;

/**
 * Rejects if the server cannot work with this database: it cannot be reached or refuses the login,
 * or migrations are missing. Missing deals are only logged, because they can be loaded while the
 * server runs, and everything except matches works without them.
 */
export async function checkDatabase(db: Database, waitMs = DATABASE_WAIT_MS): Promise<void> {
  const givesUpAt = Date.now() + waitMs;
  const pending = await withRetries(() => safely(() => countPendingMigrations(db)), {
    givesUpAt: () => givesUpAt,
    onDelay: (error) => logger.warn("The database cannot be reached yet. Trying again", error),
  });
  if (pending > 0) {
    throw new Error(`The database is not up to date. Migrations that are missing: ${pending}`);
  }
  const [deal] = await safely(() =>
    db
      .select({ id: deals.id })
      .from(deals)
      .where(and(eq(deals.drawCount, 1), eq(deals.retired, false)))
      .limit(1),
  );
  if (deal === undefined) {
    logger.error("The database has no deals, so no match can start. Load them with import-deals");
  }
}
