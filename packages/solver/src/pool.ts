import { createDeal, createGame, type GameSettings, type Seed } from "@solitaire-clash/shared";
import { difficultyScore } from "./difficulty.ts";
import type { Solver } from "./solve.ts";

/** One line of a pool file (JSON Lines): a deal that was solved and checked. The seed is SECRET. */
export interface PoolRecord {
  readonly seed: Seed;
  readonly drawCount: GameSettings["drawCount"];
  /** 0 to 100, see `difficultyScore`. */
  readonly difficulty: number;
  /** Moves in the solver's win, counting draws and recycles. Not the shortest possible win. */
  readonly solutionLength: number;
}

/** The pool record for a seed, or why it may not be in the pool. */
export function checkSeed(
  seed: Seed,
  settings: GameSettings,
  solver: Solver,
): PoolRecord | "unsolvable" | "unknown" {
  const result = solver.solve(createGame(createDeal(seed), settings));
  if (result.outcome !== "solvable") return result.outcome;
  return {
    seed,
    drawCount: settings.drawCount,
    difficulty: difficultyScore(result.positions),
    solutionLength: result.moves.length,
  };
}

/** Reads the text of a pool file. Errors name the line but never show it, because of the seed. */
export function parsePool(text: string): PoolRecord[] {
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line, index) => {
      const record = parseJson(line);
      if (!isPoolRecord(record)) throw new Error(`Line ${index + 1} is not a pool record`);
      return record;
    });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isPoolRecord(value: unknown): value is PoolRecord {
  if (typeof value !== "object" || value === null) return false;
  const { seed, drawCount, difficulty, solutionLength } = value as Record<string, unknown>;
  return (
    typeof seed === "string" &&
    /^[0-9a-f]{64}$/.test(seed) &&
    (drawCount === 1 || drawCount === 3) &&
    Number.isInteger(difficulty) &&
    Number.isInteger(solutionLength)
  );
}
