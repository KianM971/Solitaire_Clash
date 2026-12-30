/**
 * Loads a pool file into the database: `pnpm --filter @solitaire-clash/server import-deals <file>`.
 *
 * Run it on the computer that has the pool file, not in the production image. The file is secret and
 * never goes into the image, and neither does the solver, which reads it. The database is the one
 * in DATABASE_URL, from the environment or from packages/db/.env like for `migrate`. The connection
 * is encrypted, so a database on another computer also needs DATABASE_CA_CERT.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createDatabase, readDatabaseSettings } from "@solitaire-clash/db";
import { importPool } from "./import-pool.ts";

try {
  await run(process.argv.slice(2));
} catch (error) {
  // Only the message: other parts of an error can hold the address of the database.
  console.error(`The deals were not loaded. ${error instanceof Error ? error.message : ""}`);
  process.exitCode = 1;
}

async function run(args: readonly string[]): Promise<void> {
  const [file] = args;
  if (file === undefined || args.length > 1) throw new Error("Name one pool file.");
  const settings = readDatabaseSettings(process.env);
  // pnpm starts scripts in the folder of the package. INIT_CWD is where the person typed it.
  const text = readFileSync(resolve(process.env.INIT_CWD ?? "", file), "utf8");
  const db = createDatabase(settings);
  try {
    console.log(await importPool(db, text));
  } finally {
    await db.$client.end();
  }
}
