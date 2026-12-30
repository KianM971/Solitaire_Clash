/** The existing tests of the economy, against Postgres instead of memory. */
import { describe } from "vitest";
import { runEconomyTestsOnPostgres } from "./economy-tests.ts";

await runEconomyTestsOnPostgres();
describe("store", async () => {
  await import("../economy/store.test.ts");
});
describe("ledger", async () => {
  await import("../economy/ledger.test.ts");
});
describe("purchases", async () => {
  await import("../economy/purchases.test.ts");
});
describe("rewards", async () => {
  await import("../economy/rewards.test.ts");
});
describe("daily reward", async () => {
  await import("../economy/daily-reward.test.ts");
});
describe("friend invite", async () => {
  await import("../economy/friend-invite.test.ts");
});
describe("cosmetics", async () => {
  await import("../economy/cosmetics.test.ts");
});
describe("account changes", async () => {
  await import("../economy/account-changes.test.ts");
});
describe("arcade tables", async () => {
  await import("../economy/arcade-tables.test.ts");
});
