/**
 * Fly runs this in the new version, before that version replaces the running one (see fly.toml).
 * Updates the database. If this fails, the deploy stops and the old version simply goes on.
 */
import { migrateDatabase } from "@solitaire-clash/db";
import { readOnlineSettings } from "./online-settings.ts";
import { safely } from "./storage/database.ts";

try {
  // All settings, also those that only the server needs: a missing one is found in time.
  const { database } = readOnlineSettings(process.env);
  await safely(() => migrateDatabase(database));
  console.log("The settings are complete, and the database is up to date.");
} catch (error) {
  // Only the message, because the log of an automatic deploy is public.
  console.error(`The new version cannot start. ${(error as Error).message}`);
  process.exitCode = 1;
}
