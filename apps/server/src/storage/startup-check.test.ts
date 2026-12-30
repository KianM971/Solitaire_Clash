import { deals } from "@solitaire-clash/db";
import {
  createEmptyDatabase,
  createTestDatabase,
  createUnreliableDatabase,
} from "@solitaire-clash/db/test-database";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { checkDatabase } from "./startup-check.ts";
import { type TestDatabase, useDeals } from "./test-helpers.ts";

let t: TestDatabase;
const log: string[] = [];
beforeAll(async () => {
  t = await createTestDatabase();
  for (const type of ["warn", "error"] as const) {
    vi.spyOn(console, type).mockImplementation((...parts) => void log.push(parts.join(" ")));
  }
}, 60_000);
afterAll(() => t.client.close());
beforeEach(async () => {
  log.length = 0;
  await t.db.delete(deals);
});

test("a database that is up to date and has deals is fine", async () => {
  await useDeals(t.db, ["a".repeat(64)]);
  await checkDatabase(t.db);
  expect(log).toEqual([]);
});

test("missing deals are only logged, because they can be loaded later", async () => {
  await checkDatabase(t.db);
  await t.db
    .insert(deals)
    .values({ seed: "b".repeat(64), drawCount: 3, difficulty: 1, solutionLength: 9 });
  await checkDatabase(t.db);
  const problem = expect.stringContaining("The database has no deals");
  expect(log).toEqual([problem, problem]);
});

test("missing migrations stop the start", async () => {
  const { client, db } = await createEmptyDatabase();
  await expect(checkDatabase(db)).rejects.toThrow("The database is not up to date");
  await client.close();
});

test("a short outage is waited out, and a long one stops the start", async () => {
  let losses = 1;
  const short = createUnreliableDatabase(t.client, () => (losses-- > 0 ? "begin" : null));
  await checkDatabase(short, 10_000);
  expect(log[0]).toContain("cannot be reached yet");
  const long = createUnreliableDatabase(t.client, () => "begin");
  await expect(checkDatabase(long, 300)).rejects.toThrow(
    "The database query failed (CONNECTION_CLOSED)",
  );
  expect(log.join()).not.toContain("db.example");
});
