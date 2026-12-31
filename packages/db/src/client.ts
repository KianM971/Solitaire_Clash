import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";
import { type DatabaseSettings, isLocalDatabase } from "./settings.ts";

/** A database or an open transaction, whatever the driver. Use it for function parameters. */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

/** For `drizzle()` with any driver. Columns are camelCase here and snake_case in SQL. */
export const databaseOptions = { schema, casing: "snake_case" } as const;

/**
 * A connection can go silent without being closed. The driver then keeps it, and once all of its
 * connections are like that, nothing works any more until the network notices, which takes many
 * minutes. After this time without an answer, it closes the connection and opens another one.
 */
const QUERY_TIMEOUT_SECONDS = 5;

/**
 * Opens a connection pool. It connects on the first query; close it with `$client.end()`.
 *
 * Use Supabase's session pooler or direct connection. The transaction pooler (port 6543) does not
 * support the prepared statements this driver uses.
 */
export function createDatabase(settings: DatabaseSettings) {
  return drizzle(
    postgres(settings.connectionString, {
      ...encryption(settings),
      query_timeout: QUERY_TIMEOUT_SECONDS,
    }),
    databaseOptions,
  );
}

/**
 * The driver does not encrypt by default. With this it always does, whatever `sslmode` says, and
 * only talks to a server that proves with its certificate that it is the right one.
 */
export function encryption({ connectionString, caCertificate }: DatabaseSettings) {
  if (caCertificate !== undefined) return { ssl: { ca: caCertificate, rejectUnauthorized: true } };
  if (isLocalDatabase(connectionString)) return {};
  throw new Error("A database on another computer needs a certificate");
}
