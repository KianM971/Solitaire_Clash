/** Brings a database up to date, and tells whether it is. */
import { fileURLToPath } from "node:url";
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
/** Any number that nothing else in this database uses for a lock. */
const MIGRATION_LOCK = 20_270_101;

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
    // Two updates at once would both find the same migration missing. The lock ends with the
    // connection.
    await client`select pg_advisory_lock(${MIGRATION_LOCK})`;
    const db = drizzle(client, databaseOptions);
    await migrate(db, { migrationsFolder });
    if ((await countPendingMigrations(db)) > 0) {
      throw new Error("A migration was skipped, because a newer one had been applied before it");
    }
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
  const applied = await findApplied(db);
  // Drizzle itself only looks at the newest one. It would not notice one that it skipped, for
  // example because somebody had applied a newer one from an unfinished branch.
  return migrations.filter(({ folderMillis }) => !applied.has(folderMillis)).length;
}

async function findApplied(db: Database): Promise<ReadonlySet<number | null>> {
  try {
    const rows = await db.select().from(appliedMigrations);
    return new Set(rows.map(({ createdAt }) => createdAt));
  } catch (error) {
    const { code } = ((error as Error).cause ?? {}) as { code?: unknown };
    if (code === UNDEFINED_TABLE) return new Set(); // Nothing was ever applied.
    throw error;
  }
}
