import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDeal, createGame } from "@solitaire-clash/shared";
import { afterAll, describe, expect, test } from "vitest";
import { difficultyScore } from "./difficulty.ts";
import { checkSeed, type PoolRecord, parsePool } from "./pool.ts";
import { createSolver } from "./solve.ts";
import { testSeed } from "./test-helpers.ts";

test("difficulty grows with the search and stays within 0 to 100", () => {
  const scores = [1, 100, 1_000, 10_000, 100_000, 10_000_000].map(difficultyScore);
  expect(scores).toEqual([0, 0, 33, 67, 100, 100]);
});

describe("checkSeed", () => {
  const settings = { drawCount: 1 } as const;

  test("describes a solvable deal", () => {
    const solver = createSolver();
    const result = solver.solve(createGame(createDeal(testSeed(0)), settings));
    if (result.outcome !== "solvable") throw new Error("This deal should be solvable");
    expect(checkSeed(testSeed(0), settings, solver)).toEqual({
      seed: testSeed(0),
      drawCount: 1,
      difficulty: difficultyScore(result.positions),
      solutionLength: result.moves.length,
    });
  });

  test("gives no record for unsolvable and unknown deals", () => {
    expect(checkSeed(testSeed(44), settings, createSolver())).toBe("unsolvable");
    expect(checkSeed(testSeed(0), settings, createSolver(50))).toBe("unknown");
  });
});

describe("parsePool", () => {
  const record: PoolRecord = { seed: testSeed(1), drawCount: 1, difficulty: 5, solutionLength: 99 };

  test("reads one record per line", () => {
    const line = `${JSON.stringify(record)}\n`;
    expect(parsePool("")).toEqual([]);
    expect(parsePool(line + line)).toEqual([record, record]);
  });

  test.each([
    "{",
    "null",
    "{}",
    JSON.stringify({ ...record, seed: "abc" }),
    JSON.stringify({ ...record, drawCount: 2 }),
    JSON.stringify({ ...record, difficulty: "5" }),
  ])("refuses %s without showing the line", (line) => {
    expect(() => parsePool(`${JSON.stringify(record)}\n${line}\n`)).toThrow(
      /^Line 2 is not a pool record$/,
    );
  });
});

describe("the generate-pool command", () => {
  const folder = mkdtempSync(join(tmpdir(), "solitaire-pool-"));
  afterAll(() => rmSync(folder, { recursive: true }));
  const file = join(folder, "test.jsonl");

  const run = (...args: string[]) => {
    const script = join(import.meta.dirname, "generate-pool.ts");
    const limits = ["--workers", "2", "--max-positions", "5000"];
    const result = spawnSync(process.execPath, [script, ...limits, ...args], { encoding: "utf8" });
    const output = result.stdout + result.stderr;
    expect(output).not.toMatch(/[0-9a-f]{32}/);
    return { status: result.status, output };
  };

  test("writes solvable deals, and continues a file that was cut off", () => {
    expect(run("--count", "5", "--out", file)).toMatchObject({ status: 0 });
    const first = readFileSync(file, "utf8");
    expect(parsePool(first)).toHaveLength(5);

    appendFileSync(file, '{"seed":"12');
    expect(run("--count", "8", "--out", file)).toMatchObject({ status: 0 });
    const second = readFileSync(file, "utf8");
    expect(second.startsWith(first)).toBe(true);
    const records = parsePool(second);
    expect(records).toHaveLength(8);
    expect(new Set(records.map(({ seed }) => seed)).size).toBe(8);

    const solver = createSolver(5_000);
    for (const record of records) {
      expect(checkSeed(record.seed, { drawCount: 1 }, solver)).toEqual(record);
    }
  }, 30_000);

  test("leaves a full file alone and does not mix draw counts", () => {
    const pool = `${JSON.stringify({ seed: testSeed(1), drawCount: 1, difficulty: 5, solutionLength: 99 })}\n`;
    const full = join(folder, "full.jsonl");
    writeFileSync(full, pool);
    expect(run("--count", "1", "--out", full).status).toBe(0);
    const other = run("--count", "2", "--draw", "3", "--out", full);
    expect(other.status).toBe(1);
    expect(other.output).toContain("another draw count");
    expect(readFileSync(full, "utf8")).toBe(pool);
  }, 30_000);

  test("refuses a file name that Git does not ignore", () => {
    const visible = join(folder, "pool.json");
    expect(run("--count", "1", "--out", visible)).toMatchObject({ status: 1 });
    expect(existsSync(visible)).toBe(false);
  }, 30_000);

  test("measures without writing anything", () => {
    const { status, output } = run("--sample", "15");
    expect(status).toBe(0);
    expect(output).toContain("15 deals tried");
  }, 30_000);
});
