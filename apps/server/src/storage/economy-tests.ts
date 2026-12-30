import { createTestDatabase } from "@solitaire-clash/db/test-database";
import { afterAll, vi } from "vitest";
import { useTestStore } from "../economy/test-helpers.ts";
import { createNamedStore } from "./test-helpers.ts";

/**
 * Makes the tests of the economy run against Postgres. Import such a test file after calling this,
 * and its tests run in the importing file, all in one database.
 */
export async function runEconomyTestsOnPostgres(): Promise<void> {
  vi.setConfig({ hookTimeout: 120_000 });
  const { client, db } = await createTestDatabase();
  afterAll(() => client.close());
  useTestStore(() => createNamedStore(db));
}
