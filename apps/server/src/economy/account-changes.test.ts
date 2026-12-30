import { expect, test } from "vitest";
import type { EconomyStore } from "./index.ts";
import {
  createBusyStore,
  createTestEconomy,
  createTestStore,
  draft,
  giveCoins,
} from "./test-helpers.ts";

/** Counts how often each of these players is reported as changed. */
function count(watchAccount: ReturnType<typeof createTestEconomy>["economy"]["watchAccount"]) {
  const calls = { anna: 0, ben: 0 };
  watchAccount("anna", () => calls.anna++);
  watchAccount("ben", () => calls.ben++);
  return calls;
}

const oneCoin = [{ currency: "coins", amount: 1 }] as const;

test("reports a saved change to every listener of that player only", async () => {
  const { economy, ledger } = createTestEconomy();
  const calls = count(economy.watchAccount);
  let balance = 0;
  economy.watchAccount("anna", async () => {
    balance = (await economy.getAccount("anna")).balances.coins;
  });
  await giveCoins(ledger, "anna", 5);
  expect(calls).toEqual({ anna: 1, ben: 0 });
  await expect.poll(() => balance).toBe(5);
});

test("reports both players of one transaction, once each", async () => {
  const { economy, ledger } = createTestEconomy();
  await giveCoins(ledger, "anna", 50);
  await giveCoins(ledger, "ben", 50);
  const calls = count(economy.watchAccount);
  const fees = { matchId: "m", tableId: "fakeSmall", playerIds: ["anna", "ben"] } as const;
  await economy.chargeEntryFees(fees);
  expect(calls).toEqual({ anna: 1, ben: 1 });
  await economy.chargeEntryFees(fees);
  expect(calls).toEqual({ anna: 1, ben: 1 });
});

test("reports nothing if the transaction fails, even after an entry was written", async () => {
  const { economy, ledger } = createTestEconomy();
  await giveCoins(ledger, "anna", 50);
  const calls = count(economy.watchAccount);
  // Anna is charged first, and then undone because Ben cannot pay.
  await expect(
    economy.chargeEntryFees({ matchId: "m", tableId: "fakeSmall", playerIds: ["anna", "ben"] }),
  ).rejects.toMatchObject({ code: "insufficientFunds", playerId: "ben" });
  expect(calls).toEqual({ anna: 0, ben: 0 });
});

test("reports only what the last run of a repeated transaction changed", async () => {
  let runs = 0;
  const { economy, ledger } = createTestEconomy(createBusyStore(() => runs < 2));
  const calls = count(economy.watchAccount);
  await ledger.store.transaction((tx) => {
    runs++;
    return ledger.applyIn(tx, draft(runs === 1 ? "ben" : "anna", "gift", oneCoin));
  });
  expect(runs).toBe(2);
  expect(calls).toEqual({ anna: 1, ben: 0 });
});

test("reports what was equipped, but not if it was undone", async () => {
  const { economy, ledger } = createTestEconomy();
  const calls = count(economy.watchAccount);
  await ledger.store.transaction((tx) => tx.setEquipped("anna", "table", null));
  expect(calls).toEqual({ anna: 1, ben: 0 });
  const undone = ledger.store.transaction(async (tx) => {
    await tx.setEquipped("ben", "table", null);
    throw new Error("undone");
  });
  await expect(undone).rejects.toThrow("undone");
  expect(calls).toEqual({ anna: 1, ben: 0 });
});

test("stops reporting to a listener that was removed, and not to the others", async () => {
  const { economy, ledger } = createTestEconomy();
  const calls = count(economy.watchAccount);
  let removedCalls = 0;
  const stop = economy.watchAccount("anna", () => removedCalls++);
  stop();
  stop();
  await giveCoins(ledger, "anna", 5);
  expect(removedCalls).toBe(0);
  expect(calls.anna).toBe(1);
});

test("reports a change whose answer got lost, as soon as the store answers again", async () => {
  const inner = createTestStore();
  let lost = 1;
  const store: EconomyStore = {
    async transaction(work) {
      const result = await inner.transaction(work);
      if (lost-- > 0) throw Object.assign(new Error("Connection lost"), { isTemporary: true });
      return result;
    },
  };
  const { economy, ledger } = createTestEconomy(store);
  const calls = count(economy.watchAccount);
  await expect(giveCoins(ledger, "anna", 5)).rejects.toThrow("Connection lost");
  expect(calls).toEqual({ anna: 0, ben: 0 });
  // The repeated request finds the entry and changes nothing.
  await giveCoins(ledger, "anna", 5);
  expect((await economy.getAccount("anna")).balances.coins).toBe(5);
  expect(calls).toEqual({ anna: 1, ben: 0 });
});
