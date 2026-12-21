/** DEVELOPMENT ONLY: reads the small pool of verified deals that `pnpm server:wifi` creates. */
import { readFileSync } from "node:fs";
import type { Seed } from "@solitaire-clash/shared";
import { parsePool } from "@solitaire-clash/solver";

/** The Draw-1 seeds in a pool file. They are secret, so no error here shows what the file holds. */
export function readDevPoolSeeds(file: string | URL): Seed[] {
  const seeds = parsePool(readPoolFile(file))
    .filter((record) => record.drawCount === 1)
    .map((record) => record.seed);
  if (seeds.length === 0) throw new Error(noDeals("has no Draw-1 deals"));
  return seeds;
}

function readPoolFile(file: string | URL): string {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error(noDeals("is missing"));
    throw error;
  }
}

function noDeals(problem: string): string {
  return `The file with the test deals ${problem}. Run "pnpm server:wifi" in the project folder: it creates the deals and then starts the server.`;
}
