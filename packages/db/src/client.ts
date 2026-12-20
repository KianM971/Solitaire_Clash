import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";

/** A database or an open transaction, whatever the driver. Use it for function parameters. */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

/** For `drizzle()` with any driver. Columns are camelCase here and snake_case in SQL. */
export const databaseOptions = { schema, casing: "snake_case" } as const;

/**
 * Opens a connection pool. It connects on the first query; close it with `$client.end()`.
 *
 * Use Supabase's direct connection or session pooler. The transaction pooler (port 6543) does not
 * support the prepared statements this driver uses.
 */
export function createDatabase(connectionString: string) {
  return drizzle(postgres(connectionString), databaseOptions);
}
