/** What every store must do. `storage/economy-tests.ts` runs this against Postgres too. */
import { expect, test } from "vitest";
import type { EconomyTransaction, LedgerEntry, TableMatch } from "./store.ts";
import { createTestStore } from "./test-helpers.ts";

const NOTHING = { coins: 0, freezes: 0 };

/** Brings a player from the totals in `before` to these numbers of coins and freezes. */
function entry(
  key: string,
  playerId: string,
  coins: number,
  freezes: number,
  before = NOTHING,
): LedgerEntry {
  const earned = coins - before.coins;
  const quantity = freezes - before.freezes;
  return {
    playerId,
    idempotencyKey: key,
    rewardId: null,
    event: {
      type: "rewardGranted",
      reason: "quest",
      matchId: null,
      id: `id of ${key} for ${playerId}`,
      createdAt: 5,
      changes: earned === 0 ? [] : [{ currency: "coins", amount: earned }],
      items: quantity === 0 ? [] : [{ itemId: "freeze", quantity }],
      balances: { coins, gems: 0, xp: 0 },
    },
    itemCounts: quantity === 0 ? [] : [{ itemId: "freeze", count: freezes }],
  };
}

/** A player's first entry, with 3 coins and one of each of these items. */
function entryWithItems(key: string, playerId: string, ...itemIds: string[]): LedgerEntry {
  const coins = entry(key, playerId, 3, 0);
  return {
    ...coins,
    event: { ...coins.event, items: itemIds.map((itemId) => ({ itemId, quantity: 1 })) },
    itemCounts: itemIds.map((itemId) => ({ itemId, count: 1 })),
  };
}

const first = entry("a", "anna", 3, 1);
const second = entry("b", "anna", 8, 2, { coins: 3, freezes: 1 });

const match: TableMatch = {
  matchId: "m",
  tableId: "t",
  playerIds: ["anna", "ben"],
  entryFee: 5,
  houseCut: 1,
  outcome: null,
};

test("starts with empty accounts", async () => {
  await createTestStore().transaction(async (tx) => {
    expect(await tx.getAccount("anna")).toEqual({
      balances: { coins: 0, gems: 0, xp: 0 },
      items: [],
    });
    expect(await tx.findEntry("anna", "a")).toBeNull();
    expect(await tx.listEntries("anna")).toEqual([]);
    expect(await tx.getEquipped("anna")).toEqual({});
    expect(await tx.findTableMatch("m")).toBeNull();
  });
});

test("keeps what is equipped apart from balances, items and entries", async () => {
  const store = createTestStore();
  await store.transaction(async (tx) => {
    // The items first, because a database can insist on them.
    await tx.appendEntry(entryWithItems("a", "anna", "back.felt", "table.felt"));
    await tx.appendEntry(entryWithItems("b", "ben", "back.felt"));
  });
  const read = () =>
    store.transaction(async (tx) => [await tx.getAccount("anna"), await tx.listEntries("anna")]);
  const before = await read();
  await store.transaction(async (tx) => {
    await tx.setEquipped("anna", "cardBack", "back.felt");
    await tx.setEquipped("anna", "table", "table.felt");
    await tx.setEquipped("ben", "cardBack", "back.felt");
    expect(await tx.getEquipped("anna")).toEqual({ cardBack: "back.felt", table: "table.felt" });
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
  const store = createTestStore();
  await store.transaction(async (tx) => {
    await tx.appendEntry(entryWithItems("a", "anna", "back.felt", "back.ivory"));
    await tx.appendEntry(entryWithItems("b", "ben", "back.felt"));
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
  const store = createTestStore();
  const check = async (tx: EconomyTransaction) => {
    expect(await tx.getAccount("anna")).toEqual({
      balances: { coins: 8, gems: 0, xp: 0 },
      items: [{ itemId: "freeze", count: 2 }],
    });
    expect(await tx.listEntries("anna")).toEqual([first, second]);
    // The first entry still has the balances of its time.
    expect(await tx.findEntry("anna", "a")).toEqual(first);
    expect(await tx.findEntry("anna", "b")).toEqual(second);
    expect(await tx.findTableMatch("m")).toEqual({ ...match, outcome: { type: "draw" } });
  };
  await store.transaction(async (tx) => {
    await tx.appendEntry(first);
    await tx.appendEntry(entry("other", "ben", 1, 1));
    await tx.appendEntry(second);
    await tx.saveTableMatch(match);
    await tx.saveTableMatch({ ...match, outcome: { type: "draw" } });
    await check(tx);
  });
  await store.transaction(check);
});

test("returns every kind of entry as it was written", async () => {
  const store = createTestStore();
  const common = { createdAt: Date.UTC(2027, 0, 1, 0, 0, 0, 7), matchId: "m", tableId: "t" };
  const entries: LedgerEntry[] = [
    {
      playerId: "anna",
      idempotencyKey: "reward",
      rewardId: "fakeWin",
      event: {
        type: "rewardGranted",
        reason: "matchPlayed",
        matchId: "m",
        id: "1",
        createdAt: common.createdAt,
        changes: [
          { currency: "coins", amount: 9_000_000_000 },
          { currency: "gems", amount: 2 },
          { currency: "xp", amount: 1 },
        ],
        items: [
          { itemId: "shield", quantity: 2 },
          { itemId: "freeze", quantity: 1 },
        ],
        balances: { coins: 9_000_000_000, gems: 2, xp: 1 },
      },
      itemCounts: [
        { itemId: "shield", count: 2 },
        { itemId: "freeze", count: 1 },
      ],
    },
    {
      playerId: "anna",
      idempotencyKey: "purchase",
      rewardId: null,
      event: {
        type: "purchase",
        purchaseId: "p",
        productId: "fakePack",
        id: "2",
        createdAt: common.createdAt,
        changes: [{ currency: "gems", amount: -2 }],
        items: [{ itemId: "freeze", quantity: 3 }],
        balances: { coins: 9_000_000_000, gems: 0, xp: 1 },
      },
      itemCounts: [{ itemId: "freeze", count: 4 }],
    },
    ...(["entryFee", "payout"] as const).map((type, index) => ({
      playerId: "anna",
      idempotencyKey: type,
      rewardId: null,
      event: {
        ...common,
        type,
        id: `${3 + index}`,
        changes: [{ currency: "coins" as const, amount: type === "payout" ? 8 : -5 }],
        items: [],
        balances: { coins: 9_000_000_000 - 5 + index * 8, gems: 0, xp: 1 },
      },
      itemCounts: [],
    })),
  ];
  await store.transaction(async (tx) => {
    for (const item of entries) await tx.appendEntry(item);
  });
  await store.transaction(async (tx) => {
    expect(await tx.listEntries("anna")).toEqual(entries);
    for (const item of entries) {
      expect(await tx.findEntry("anna", item.idempotencyKey)).toEqual(item);
    }
  });
});

test("leaves out items that are used up", async () => {
  const account = await createTestStore().transaction(async (tx) => {
    await tx.appendEntry(entry("a", "anna", 1, 1));
    await tx.appendEntry(entry("b", "anna", 1, 0, { coins: 1, freezes: 1 }));
    return tx.getAccount("anna");
  });
  expect(account.items).toEqual([]);
});

test("undoes everything when a transaction fails, and carries on", async () => {
  const store = createTestStore();
  await store.transaction(async (tx) => {
    await tx.appendEntry(first);
    await tx.saveTableMatch(match);
  });
  const failing = store.transaction(async (tx) => {
    await tx.appendEntry(second);
    await tx.appendEntry(entry("c", "anna", 9, 0, { coins: 8, freezes: 2 }));
    await tx.appendEntry(entry("d", "ben", 9, 4));
    await tx.saveTableMatch({ ...match, outcome: { type: "draw" } });
    throw new Error("failed on purpose");
  });
  await expect(failing).rejects.toThrow("failed on purpose");

  await store.transaction(async (tx) => {
    expect(await tx.listEntries("anna")).toEqual([first]);
    expect((await tx.getAccount("anna")).balances.coins).toBe(3);
    expect((await tx.getAccount("anna")).items).toEqual([{ itemId: "freeze", count: 1 }]);
    expect(await tx.getAccount("ben")).toEqual(await tx.getAccount("nobody"));
    expect(await tx.findEntry("anna", "b")).toBeNull();
    expect(await tx.findTableMatch("m")).toEqual(match);
  });
});

test("lets each player use a key once", async () => {
  const store = createTestStore();
  const sameKey = entry("a", "ben", 4, 1);
  await store.transaction((tx) => tx.appendEntry(first));
  await store.transaction((tx) => tx.appendEntry(sameKey));
  const again = entry("a", "anna", 8, 2, { coins: 3, freezes: 1 });
  await expect(store.transaction((tx) => tx.appendEntry(again))).rejects.toThrow();
  await store.transaction(async (tx) => {
    expect(await tx.findEntry("anna", "a")).toEqual(first);
    expect(await tx.findEntry("ben", "a")).toEqual(sameKey);
    expect(await tx.findEntry("cleo", "a")).toBeNull();
  });
});

test.each<[string, LedgerEntry]>([
  ["balances", { ...second, event: { ...second.event, balances: { coins: 9, gems: 0, xp: 0 } } }],
  ["item counts", { ...second, itemCounts: [{ itemId: "freeze", count: 3 }] }],
  ["missing item counts", { ...second, itemCounts: [] }],
])("refuses an entry with wrong %s", async (_, wrong) => {
  const store = createTestStore();
  await store.transaction((tx) => tx.appendEntry(first));
  await expect(store.transaction((tx) => tx.appendEntry(wrong))).rejects.toThrow();
  await store.transaction(async (tx) => {
    expect(await tx.listEntries("anna")).toEqual([first]);
    expect((await tx.getAccount("anna")).balances.coins).toBe(3);
  });
});

test("gives simultaneous transactions the result of running one after another", async () => {
  const store = createTestStore();
  const addOne = (key: string) =>
    store.transaction(async (tx) => {
      const { coins } = (await tx.getAccount("anna")).balances;
      await new Promise((resolve) => setImmediate(resolve));
      await tx.appendEntry(entry(key, "anna", coins + 1, 0, { coins, freezes: 0 }));
    });
  await Promise.all(Array.from({ length: 20 }, (_, index) => addOne(`key ${index}`)));
  const account = await store.transaction((tx) => tx.getAccount("anna"));
  expect(account.balances.coins).toBe(20);
});

test("does not share its data with callers", async () => {
  const store = createTestStore();
  const written = structuredClone(first);
  await store.transaction((tx) => tx.appendEntry(written));
  (written.event.balances as { coins: number }).coins = 999;
  const read = await store.transaction((tx) => tx.getAccount("anna"));
  (read.balances as { coins: number }).coins = 999;
  expect((await store.transaction((tx) => tx.getAccount("anna"))).balances.coins).toBe(3);
});

test("refuses to use a transaction after its end", async () => {
  const leaked = await createTestStore().transaction(async (tx) => ({ tx }));
  await expect(leaked.tx.appendEntry(first)).rejects.toThrow("ended");
  await expect(leaked.tx.getAccount("anna")).rejects.toThrow("ended");
});
