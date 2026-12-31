/** FOR TESTS: databases on a real Postgres server, for what PGlite cannot do with one connection. */
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { isLocalDatabase } from "./settings.ts";
import { SUPABASE_SETUP } from "./test-database.ts";

/**
 * Creates an empty database next to the one in `url`, with the parts of Supabase that migrations
 * need. The one in `url` is not changed, but the Postgres server gets Supabase's roles. So this
 * refuses everything that is not clearly there for tests: it must be on this computer, and the name
 * of its database must end in "_test".
 */
export async function createRealDatabase(url: string) {
  if (!isLocalDatabase(url) || !new URL(url).pathname.endsWith("_test")) {
    throw new Error("Only a local database with a name that ends in _test can be used for tests");
  }
  const name = `clash_${randomUUID().replaceAll("-", "")}_test`;
  const admin = postgres(url, { max: 1 });
  await admin.unsafe(`create database ${name}`);

  const created = new URL(url);
  created.pathname = `/${name}`;
  const connectionString = created.toString();
  const setup = postgres(connectionString, { max: 1 });
  await setup.unsafe(SUPABASE_SETUP);
  await setup.end();

  return {
    connectionString,
    async drop(): Promise<void> {
      await admin.unsafe(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}
