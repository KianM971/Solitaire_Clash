import { describe, expect, test } from "vitest";
import { createMemoryStore } from "./memory-store.ts";
import type { EconomyStore, EconomyTransaction, LedgerEntry, TableMatch } from "./store.ts";

function entry(key: string, playerId: string, coins: number, freezes: number): LedgerEntry {
  return {
    playerId,
    idempotencyKey: key,
    rewardId: null,
    event: {
      type: "rewardGranted",
      reason: "quest",
      matchId: null,
      id: `id of ${key}`,
      createdAt: 5,
      changes: [{ currency: "coins", amount: coins }],
      items: [],
      balances: { coins, gems: 0, xp: 0 },
    },
    itemCounts: [{ itemId: "freeze", count: freezes }],
  };
}

function withItems(item: LedgerEntry, ...itemIds: string[]): LedgerEntry {
  return { ...item, itemCounts: itemIds.map((itemId) => ({ itemId, count: 1 })) };
}

const match: TableMatch = {
  matchId: "m",
  tableId: "t",
  playerIds: ["anna", "ben"],
  entryFee: 5,
  houseCut: 1,
  outcome: null,
};

// What every store must do. Add the Postgres store to this list when it exists.
describe.each<[string, () => EconomyStore]>([["memory store", createMemoryStore]])(
  "%s",
  (_, createStore) => {
    test("starts with empty accounts", async () => {
      await createStore().transaction(async (tx) => {
        expect(await tx.getAccount("anna")).toEqual({
          balances: { coins: 0, gems: 0, xp: 0 },
          items: [],
        });
        expect(await tx.findEntry("a")).toBeNull();
        expect(await tx.listEntries("anna")).toEqual([]);
        expect(await tx.getEquipped("anna")).toEqual({});
        expect(await tx.findTableMatch("m")).toBeNull();
      });
    });

    test("keeps what is equipped apart from balances, items and entries", async () => {
      const store = createStore();
      await store.transaction(async (tx) => {
        // The items first, because a database can insist on them.
        await tx.appendEntry(withItems(entry("a", "anna", 3, 1), "back.felt", "table.felt"));
        await tx.appendEntry(withItems(entry("b", "ben", 3, 1), "back.felt"));
      });
      const read = () =>
        store.transaction(async (tx) => [
          await tx.getAccount("anna"),
          await tx.listEntries("anna"),
        ]);
      const before = await read();
      await store.transaction(async (tx) => {
        await tx.setEquipped("anna", "cardBack", "back.felt");
        await tx.setEquipped("anna", "table", "table.felt");
        await tx.setEquipped("ben", "cardBack", "back.felt");
        expect(await tx.getEquipped("anna")).toEqual({
          cardBack: "back.felt",
          table: "table.felt",
        });
      });
      await store.transaction(async (tx) => {
        await tx.setEquipped("anna", "cardBack", null);
        await tx.setEquipped("anna", "cardFace", null);
      });
      await store.transaction(async (tx) => {
        expect(await tx.getEquipped("anna")).toEqual({ table: "table.felt" });
        expect(await tx.getEquipped("ben")).toEqual({ cardBack: "back.felt" });
      });
      expect(await read()).toEqual(before);
    });

    test("undoes what was equipped when a transaction fails", async () => {
      const store = createStore();
      await store.transaction(async (tx) => {
        await tx.appendEntry(withItems(entry("a", "anna", 3, 1), "back.felt", "back.ivory"));
        await tx.appendEntry(withItems(entry("b", "ben", 3, 1), "back.felt"));
        await tx.setEquipped("anna", "cardBack", "back.felt");
      });
      const failing = store.transaction(async (tx) => {
        await tx.setEquipped("anna", "cardBack", null);
        await tx.setEquipped("anna", "cardBack", "back.ivory");
        await tx.setEquipped("ben", "cardBack", "back.felt");
        throw new Error("failed on purpose");
      });
      await expect(failing).rejects.toThrow("failed on purpose");
      await store.transaction(async (tx) => {
        expect(await tx.getEquipped("anna")).toEqual({ cardBack: "back.felt" });
        expect(await tx.getEquipped("ben")).toEqual({});
      });
    });

    test("keeps what a transaction wrote, and shows it within the transaction", async () => {
      const store = createStore();
      const check = async (tx: EconomyTransaction) => {
        expect(await tx.getAccount("anna")).toEqual({
          balances: { coins: 8, gems: 0, xp: 0 },
          items: [{ itemId: "freeze", count: 2 }],
        });
        expect(await tx.listEntries("anna")).toEqual([
          entry("a", "anna", 3, 1),
          entry("b", "anna", 8, 2),
        ]);
        expect(await tx.findEntry("b")).toEqual(entry("b", "anna", 8, 2));
        expect(await tx.findTableMatch("m")).toEqual({ ...match, outcome: { type: "draw" } });
      };
      await store.transaction(async (tx) => {
        await tx.appendEntry(entry("a", "anna", 3, 1));
        await tx.appendEntry(entry("other", "ben", 1, 1));
        await tx.appendEntry(entry("b", "anna", 8, 2));
        await tx.saveTableMatch(match);
        await tx.saveTableMatch({ ...match, outcome: { type: "draw" } });
        await check(tx);
      });
      await store.transaction(check);
    });

    test("leaves out items that are used up", async () => {
      const account = await createStore().transaction(async (tx) => {
        await tx.appendEntry(entry("a", "anna", 1, 1));
        await tx.appendEntry(entry("b", "anna", 1, 0));
        return tx.getAccount("anna");
      });
      expect(account.items).toEqual([]);
    });

    test("undoes everything when a transaction fails, and carries on", async () => {
      const store = createStore();
      await store.transaction(async (tx) => {
        await tx.appendEntry(entry("a", "anna", 3, 1));
        await tx.saveTableMatch(match);
      });
      const failing = store.transaction(async (tx) => {
        await tx.appendEntry(entry("b", "anna", 8, 2));
        await tx.appendEntry(entry("c", "anna", 9, 0));
        await tx.appendEntry(entry("d", "ben", 9, 4));
        await tx.saveTableMatch({ ...match, outcome: { type: "draw" } });
        throw new Error("failed on purpose");
      });
      await expect(failing).rejects.toThrow("failed on purpose");

      await store.transaction(async (tx) => {
        expect(await tx.listEntries("anna")).toEqual([entry("a", "anna", 3, 1)]);
        expect((await tx.getAccount("anna")).balances.coins).toBe(3);
        expect((await tx.getAccount("anna")).items).toEqual([{ itemId: "freeze", count: 1 }]);
        expect(await tx.getAccount("ben")).toEqual(await tx.getAccount("nobody"));
        expect(await tx.findEntry("b")).toBeNull();
        expect(await tx.findTableMatch("m")).toEqual(match);
      });
    });

    test("never lets a key be used twice", async () => {
      const store = createStore();
      await store.transaction((tx) => tx.appendEntry(entry("a", "anna", 3, 1)));
      const again = store.transaction((tx) => tx.appendEntry(entry("a", "ben", 4, 1)));
      await expect(again).rejects.toThrow();
    });

    test("gives simultaneous transactions the result of running one after another", async () => {
      const store = createStore();
      const addOne = (key: string) =>
        store.transaction(async (tx) => {
          const { balances } = await tx.getAccount("anna");
          await new Promise((resolve) => setImmediate(resolve));
          await tx.appendEntry(entry(key, "anna", balances.coins + 1, 0));
        });
      await Promise.all(Array.from({ length: 20 }, (_, index) => addOne(`key ${index}`)));
      const account = await store.transaction((tx) => tx.getAccount("anna"));
      expect(account.balances.coins).toBe(20);
    });
  },
);

describe("createMemoryStore", () => {
  test("does not share its data with callers", async () => {
    const store = createMemoryStore();
    const written = structuredClone(entry("a", "anna", 3, 1));
    await store.transaction((tx) => tx.appendEntry(written));
    (written.event.balances as { coins: number }).coins = 999;
    const read = await store.transaction((tx) => tx.getAccount("anna"));
    (read.balances as { coins: number }).coins = 999;
    expect((await store.transaction((tx) => tx.getAccount("anna"))).balances.coins).toBe(3);
  });

  test("refuses to use a transaction after its end", async () => {
    const store = createMemoryStore();
    const leaked = await store.transaction(async (tx) => ({ tx }));
    await expect(leaked.tx.appendEntry(entry("a", "anna", 3, 1))).rejects.toThrow("ended");
  });
});
