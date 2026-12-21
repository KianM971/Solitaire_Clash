import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readDevPoolSeeds } from "./dev-pool.ts";

const SEED_A = "a".repeat(64);
const SEED_B = "b".repeat(64);

let folder: string;
let file: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "dev-pool-"));
  file = join(folder, "pool.jsonl");
});

afterEach(() => {
  rmSync(folder, { recursive: true });
});

function line(seed: string, drawCount: number): string {
  return `${JSON.stringify({ seed, drawCount, difficulty: 10, solutionLength: 100 })}\n`;
}

test("only Draw-1 deals are used", () => {
  writeFileSync(file, line(SEED_A, 1) + line(SEED_B, 3));
  expect(readDevPoolSeeds(file)).toEqual([SEED_A]);
});

test("a missing, empty or Draw-3-only file says which command to run", () => {
  expect(() => readDevPoolSeeds(file)).toThrow(/missing.*pnpm server:wifi/);
  for (const text of ["", "\n", line(SEED_B, 3)]) {
    writeFileSync(file, text);
    expect(() => readDevPoolSeeds(file)).toThrow(/no Draw-1 deals.*pnpm server:wifi/);
  }
});

test("a damaged file is refused without showing what is in it", () => {
  writeFileSync(file, `${line(SEED_A, 1)}{"seed":"${SEED_B}"`);
  let message = "";
  try {
    readDevPoolSeeds(file);
  } catch (error) {
    message = String(error);
  }
  expect(message).toContain("Line 2");
  expect(message).not.toMatch(/aaaa|bbbb/);
});
