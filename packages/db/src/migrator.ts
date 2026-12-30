/** Brings a database up to date, and tells whether it is. */
import { fileURLToPath } from "node:url";
import { desc } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { bigint, pgSchema } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { type Database, databaseOptions, encryption } from "./client.ts";
import type { DatabaseSettings } from "./settings.ts";

export const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

/** Where Drizzle remembers what it has applied. `created_at` is the `when` of the journal. */
const appliedMigrations = pgSchema("drizzle").table("__drizzle_migrations", {
  createdAt: bigint({ mode: "number" }),
});
const UNDEFINED_TABLE = "42P01";

/**
 * Applies all new migrations in one transaction, so a failure changes nothing. Safe to repeat.
 *
 * It has a connection of its own without the time limit of `createDatabase`, because a migration may
 * take longer than a query of the game.
 */
export async function migrateDatabase(settings: DatabaseSettings): Promise<void> {
  const client = postgres(settings.connectionString, {
    ...encryption(settings),
    max: 1,
    onnotice: () => {}, // "Already exists, skipping", every time.
  });
  try {
    // The old version of the server is still running. A migration that waits for a table blocks
    // everyone else who needs it, so it must rather fail.
    await client`set lock_timeout = '10s'`;
    await migrate(drizzle(client, databaseOptions), { migrationsFolder });
  } finally {
    await client.end({ timeout: 5 });
  }
}

/**
 * How many migrations of this version are missing in the database. A database that is newer than
 * this version has none missing: that is normal after going back to an older version.
 */
export async function countPendingMigrations(db: Database): Promise<number> {
  const migrations = readMigrationFiles({ migrationsFolder });
  // The same rule as in Drizzle: only the newest one counts.
  const newest = await findNewestApplied(db);
  return migrations.filter(({ folderMillis }) => folderMillis > newest).length;
}

async function findNewestApplied(db: Database): Promise<number> {
  try {
    const [row] = await db
      .select()
      .from(appliedMigrations)
      .orderBy(desc(appliedMigrations.createdAt))
      .limit(1);
    return row?.createdAt ?? Number.NEGATIVE_INFINITY;
  } catch (error) {
    const { code } = ((error as Error).cause ?? {}) as { code?: unknown };
    if (code === UNDEFINED_TABLE) return Number.NEGATIVE_INFINITY; // Nothing was ever applied.
    throw error;
  }
}
