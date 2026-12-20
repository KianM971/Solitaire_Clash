import { randomBytes } from "node:crypto";
import { parentPort, workerData } from "node:worker_threads";
import { type GameSettings, seedFromBytes } from "@solitaire-clash/shared";
import { checkSeed, type PoolRecord } from "./pool.ts";
import { createSolver } from "./solve.ts";

export interface WorkerOptions {
  readonly settings: GameSettings;
  readonly maxPositions: number;
}

export interface Batch {
  readonly records: PoolRecord[];
  readonly unsolvable: number;
  readonly unknown: number;
}

if (parentPort === null) throw new Error("Start this file through generate-pool.ts");
const port = parentPort;
const { settings, maxPositions } = workerData as WorkerOptions;
const solver = createSolver(maxPositions);

/** Each message is the number of new deals to try. */
port.on("message", (dealCount: number) => {
  const records: PoolRecord[] = [];
  const rejected = { unsolvable: 0, unknown: 0 };
  for (let deal = 0; deal < dealCount; deal++) {
    const result = checkSeed(seedFromBytes(randomBytes(32)), settings, solver);
    if (typeof result === "string") rejected[result]++;
    else records.push(result);
  }
  port.postMessage({ records, ...rejected } satisfies Batch);
});
