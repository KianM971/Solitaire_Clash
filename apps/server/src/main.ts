/** Starts the server in production. Must never import development services. */
import { createDatabase } from "@solitaire-clash/db";
import { createGameServer } from "./index.ts";
import { readOnlineSettings } from "./online-settings.ts";
import { createOnlineServices } from "./storage/index.ts";
import { checkDatabase } from "./storage/startup-check.ts";

/** For queries that still run when all matches are saved. */
const CLOSE_LIMIT_SECONDS = 5;
/**
 * Rooms wait up to `saveWaitMs` until their matches are saved, and then the database closes. This
 * is for the case that something else hangs. It must stay below `kill_timeout` in fly.toml.
 */
const STOP_LIMIT_MS = 25_000;

try {
  await start();
} catch (error) {
  // Only the message: other parts of an error can hold the address of the database.
  console.error(`Refusing to start. ${(error as Error).message}`);
  process.exit(1);
}

async function start(): Promise<void> {
  const { database, supabase, match, port } = readOnlineSettings(process.env);
  const db = createDatabase(database);
  const services = createOnlineServices(db, supabase);
  await checkDatabase(db);

  // Colyseus calls these on SIGTERM and ends the process afterwards.
  const server = createGameServer(services, match);
  server.onBeforeShutdown(() => {
    console.log("Stopping. Running matches end without a result.");
    setTimeout(() => {
      console.error("Stopping took too long, so something may not be saved.");
      process.exit(1);
    }, STOP_LIMIT_MS);
  });
  server.onShutdown(async () => {
    await db.$client.end({ timeout: CLOSE_LIMIT_SECONDS });
    console.log("The server has stopped.");
  });
  await server.listen(port);
  console.log(`Game server listening on port ${port}`);
}
