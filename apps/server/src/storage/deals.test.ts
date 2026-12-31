import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deals, eq } from "@solitaire-clash/db";
import { createTestDatabase } from "@solitaire-clash/db/test-database";
import type { PoolRecord } from "@solitaire-clash/solver";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { addDeals, createPostgresDeals } from "./deals.ts";
import { importPool } from "./import-pool.ts";
import type { TestDatabase } from "./test-helpers.ts";

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);
afterAll(() => t.client.close());
beforeEach(async () => {
  await t.db.delete(deals);
});

type DealRow = typeof deals.$inferInsert;

const newSeed = () => randomBytes(32).toString("hex");

async function addDeal(change: Partial<DealRow> = {}): Promise<{ id: string; seed: string }> {
  const row = { seed: newSeed(), drawCount: 1, difficulty: 5, solutionLength: 90 } as const;
  const [added] = await t.db
    .insert(deals)
    .values({ ...row, ...change })
    .returning();
  return added as { id: string; seed: string };
}

async function useCounts(): Promise<Map<string, number>> {
  const rows = await t.db.select().from(deals);
  return new Map(rows.map(({ id, useCount }) => [id, useCount]));
}

describe("take", () => {
  test("returns a deal with its seed and counts the use", async () => {
    const { id, seed } = await addDeal();
    expect(await createPostgresDeals(t.db).take([])).toEqual({ dealId: id, seed });
    expect((await useCounts()).get(id)).toBe(1);
  });

  test("uses every deal once before any deal a second time, in a random order", async () => {
    const ids: string[] = [];
    for (let count = 0; count < 12; count++) ids.push((await addDeal()).id);
    const source = createPostgresDeals(t.db);
    const takeAll = async () => {
      const taken: string[] = [];
      for (const _ of ids) taken.push((await source.take([])).dealId);
      return taken;
    };
    const [first, second] = [await takeAll(), await takeAll()];
    expect(first.toSorted()).toEqual(ids.toSorted());
    expect(second.toSorted()).toEqual(ids.toSorted());
    // The chance that two random orders of 12 deals are the same is 1 in 479 million.
    expect(second).not.toEqual(first);
    expect(new Set((await useCounts()).values())).toEqual(new Set([2]));
  });

  test("never picks an excluded, retired or Draw-3 deal", async () => {
    const [used, wanted] = [await addDeal(), await addDeal({ useCount: 7 })];
    await addDeal({ retired: true });
    await addDeal({ drawCount: 3 });
    const source = createPostgresDeals(t.db);
    expect((await source.take([used.id])).dealId).toBe(wanted.id);
    await expect(source.take([used.id, wanted.id])).rejects.toThrow("No unused deal left");
    expect((await useCounts()).get(used.id)).toBe(0);
  });

  test("gives different deals to matches that ask at once", async () => {
    for (let count = 0; count < 5; count++) await addDeal();
    const source = createPostgresDeals(t.db);
    const taken = await Promise.all(Array.from({ length: 5 }, () => source.take([])));
    expect(new Set(taken.map(({ dealId }) => dealId)).size).toBe(5);
  });
});

describe("loading a pool file", () => {
  const record = (seed: string): PoolRecord => ({
    seed,
    drawCount: 1,
    difficulty: 5,
    solutionLength: 90,
  });
  const poolOf = (seeds: readonly string[]) =>
    seeds.map((seed) => `${JSON.stringify(record(seed))}\n`).join("");

  test("twice adds nothing, and keeps how often a deal was used", async () => {
    const seeds = Array.from({ length: 2_001 }, newSeed);
    const first = await importPool(t.db, poolOf(seeds));
    expect(first).toBe("Added 2001 new deals. 0 were already there.");
    const { dealId, seed } = await createPostgresDeals(t.db).take([]);
    expect(seeds).toContain(seed);
    const [stored] = await t.db.select().from(deals).where(eq(deals.id, dealId));
    expect(stored).toMatchObject({ ...record(seed), useCount: 1, retired: false });

    const second = await importPool(t.db, poolOf(seeds));
    expect(second).toBe("Added 0 new deals. 2001 were already there.");
    const longer = await importPool(t.db, poolOf([...seeds, newSeed()]));
    expect(longer).toBe("Added 1 new deals. 2001 were already there.");
    expect((await useCounts()).get(dealId)).toBe(1);
    expect(await t.db.$count(deals)).toBe(2_002);
  });

  test("a deal that is in the file twice is added once", async () => {
    const seed = newSeed();
    await importPool(t.db, poolOf([seed, seed]));
    expect(await t.db.$count(deals)).toBe(1);
  });

  test("a broken file or row is refused without showing a seed", async () => {
    const seed = newSeed();
    const errorOf = (failing: Promise<unknown>) => failing.then(String, String);
    const messages = [
      await errorOf(importPool(t.db, `${poolOf([seed])}{"seed":"${seed}"}\n`)),
      await errorOf(addDeals(t.db, [{ ...record(seed), solutionLength: 0 }])),
      await errorOf(importPool(t.db, "")),
    ];
    expect(messages).toEqual([
      "Error: Line 2 is not a pool record",
      "StorageError: The database query failed (23514, deals_solution_length_positive)",
      "Error: The pool file has no deals",
    ]);
  });

  test("the command says what is wrong, without the seeds or the address of the database", () => {
    const folder = mkdtempSync(join(tmpdir(), "solitaire-import-"));
    const file = join(folder, "test.jsonl");
    const seed = newSeed();
    writeFileSync(file, poolOf([seed]));
    const run = (args: readonly string[], url: string) => {
      const script = join(import.meta.dirname, "import-deals.ts");
      const env = { ...process.env, DATABASE_URL: url };
      const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env });
      expect(result.status).toBe(1);
      const output = result.stdout + result.stderr;
      expect(output).not.toContain(seed);
      expect(output).not.toContain("secret-password");
      return output;
    };
    try {
      expect(run([], "")).toContain("Name one pool file");
      expect(run([file], "")).toContain("DATABASE_URL is not set");
      // Nothing listens on port 1.
      const unreachable = "postgresql://user:secret-password@127.0.0.1:1/none";
      expect(run([file], unreachable)).toContain("The deals were not loaded");
      expect(run([file], "secret-password")).toContain("The deals were not loaded");
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
