/** `pnpm --filter @solitaire-clash/db migrate`: applies new migrations to the database in DATABASE_URL. */
import { migrateDatabase } from "./migrator.ts";
import { readDatabaseSettings } from "./settings.ts";

try {
  await migrateDatabase(readDatabaseSettings(process.env));
  console.log("The database is up to date.");
} catch (error) {
  // The reason is in the driver's error. Drizzle's own one only quotes the whole query.
  const { cause, message } = error as Error;
  console.error(`Nothing was changed. ${cause instanceof Error ? cause.message : message}`);
  process.exitCode = 1;
}
