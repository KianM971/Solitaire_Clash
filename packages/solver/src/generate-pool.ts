/** The command that fills a pool file with solvable deals. See the README for how to use it. */
import { appendFileSync, existsSync, mkdirSync, readFileSync, truncateSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import type { GameSettings } from "@solitaire-clash/shared";
import { parsePool } from "./pool.ts";
import type { Batch, WorkerOptions } from "./pool-worker.ts";
import { DEFAULT_MAX_POSITIONS } from "./solve.ts";

const HELP = `Usage: pnpm generate-pool --count <deals> [options]
       pnpm generate-pool --sample <deals> [options]

  --count <n>          Fill the pool file until it holds n deals. Continues an existing file.
  --sample <n>         Only try n deals and report the numbers. Writes nothing.
  --out <file>         The pool file, ending in .jsonl (default: pools/draw-<1|3>.jsonl)
  --draw <1|3>         Cards per draw (default: 1)
  --workers <n>        Deals solved at the same time (default: processors - 1, at most 4)
  --max-positions <n>  Positions per search before giving up (default: ${DEFAULT_MAX_POSITIONS})`;

const DEALS_PER_BATCH = 10;
const REPORT_EVERY_MS = 10_000;

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    // pnpm passes on the "--" in "pnpm generate-pool -- --count 5".
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: {
      count: { type: "string" },
      sample: { type: "string" },
      out: { type: "string" },
      draw: { type: "string", default: "1" },
      workers: { type: "string" },
      "max-positions": { type: "string", default: String(DEFAULT_MAX_POSITIONS) },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) return console.log(HELP);
  if ((values.count === undefined) === (values.sample === undefined)) {
    throw new Error(`Give either --count or --sample.\n\n${HELP}`);
  }
  if (values.draw !== "1" && values.draw !== "3") throw new Error("--draw must be 1 or 3");
  const settings: GameSettings = { drawCount: values.draw === "1" ? 1 : 3 };
  const maxPositions = wholeNumber("--max-positions", values["max-positions"]);
  const defaultWorkers = Math.min(4, Math.max(1, availableParallelism() - 1));
  const workers = wholeNumber("--workers", values.workers ?? String(defaultWorkers));

  const run = { options: { settings, maxPositions }, workers };
  if (values.sample !== undefined) {
    const sample = wholeNumber("--sample", values.sample);
    let given = 0;
    await generate(run, () => {
      const deals = Math.min(DEALS_PER_BATCH, sample - given);
      given += deals;
      return deals;
    });
    return;
  }

  const count = wholeNumber("--count", values.count ?? "");
  const poolFolder = join(import.meta.dirname, "..", "pools");
  const file = resolve(values.out ?? join(poolFolder, `draw-${settings.drawCount}.jsonl`));
  // Git ignores *.jsonl. Any other name could end up in a commit by accident.
  if (!file.endsWith(".jsonl")) throw new Error("--out must end in .jsonl");
  mkdirSync(dirname(file), { recursive: true });
  let saved = openPool(file, settings);
  console.log(`${file} holds ${saved} of ${count} deals`);
  if (saved >= count) return;

  await generate(run, (batch) => {
    const records = batch?.records.slice(0, count - saved) ?? [];
    if (records.length > 0) {
      appendFileSync(file, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
      saved += records.length;
    }
    return saved < count ? DEALS_PER_BATCH : 0;
  });
  console.log(`${file} holds ${saved} deals. Keep it secret: whoever has it can look up deals.`);
}

/** Checks an existing pool file and returns how many deals it holds. */
function openPool(file: string, settings: GameSettings): number {
  if (!existsSync(file)) return 0;
  const text = readFileSync(file, "utf8");
  // A line without an end is left over from a run that was killed while writing.
  const complete = text.slice(0, text.lastIndexOf("\n") + 1);
  const records = parsePool(complete);
  if (records.some(({ drawCount }) => drawCount !== settings.drawCount)) {
    throw new Error("This pool file has deals with another draw count. Use a different file.");
  }
  if (complete.length < text.length) truncateSync(file, Buffer.byteLength(complete));
  return records.length;
}

/**
 * Keeps the workers busy. `next` gets each finished batch (none for a worker's first call) and
 * returns how many deals that worker should try next. 0 stops the worker.
 */
async function generate(
  run: { options: WorkerOptions; workers: number },
  next: (batch?: Batch) => number,
): Promise<void> {
  const total = { solvable: 0, unsolvable: 0, unknown: 0 };
  const started = performance.now();
  const report = () => console.log(describe(total, (performance.now() - started) / 1000));
  const timer = setInterval(report, REPORT_EVERY_MS);

  const workers: Worker[] = [];
  const runWorker = () =>
    new Promise<void>((done, fail) => {
      const worker = new Worker(new URL("./pool-worker.ts", import.meta.url), {
        workerData: run.options,
      });
      workers.push(worker);
      const askForMore = (batch?: Batch) => {
        const deals = next(batch);
        if (deals > 0) worker.postMessage(deals);
        else done();
      };
      worker.on("message", (batch: Batch) => {
        total.solvable += batch.records.length;
        total.unsolvable += batch.unsolvable;
        total.unknown += batch.unknown;
        askForMore(batch);
      });
      worker.on("error", fail);
      askForMore();
    });
  try {
    await Promise.all(Array.from({ length: run.workers }, runWorker));
    report();
  } finally {
    clearInterval(timer);
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
}

function describe(
  total: { solvable: number; unsolvable: number; unknown: number },
  seconds: number,
): string {
  const tried = total.solvable + total.unsolvable + total.unknown;
  const percent = (count: number) => `${((100 * count) / Math.max(1, tried)).toFixed(1)}%`;
  const perSecond = total.solvable / seconds;
  return [
    `${tried} deals tried in ${seconds.toFixed(0)} s`,
    `${percent(total.solvable)} solvable`,
    `${percent(total.unsolvable)} unsolvable`,
    `${percent(total.unknown)} unknown`,
    `${(tried / seconds).toFixed(1)} tried and ${perSecond.toFixed(1)} kept per second`,
    `50,000 deals take ${(50_000 / perSecond / 60).toFixed(0)} min`,
  ].join(", ");
}

function wholeNumber(name: string, text: string): number {
  const number = Number(text);
  if (!Number.isInteger(number) || number < 1) throw new Error(`${name} must be a whole number`);
  return number;
}
