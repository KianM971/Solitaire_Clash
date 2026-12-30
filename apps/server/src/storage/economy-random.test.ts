/** Thousands of random operations against Postgres. On its own, because it takes the longest. */
import { runEconomyTestsOnPostgres } from "./economy-tests.ts";

await runEconomyTestsOnPostgres();
await import("../economy/index.test.ts");
