import type { BalanceChange } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { createLedger, keyFrom } from "./ledger.ts";
import {
  createBusyStore,
  createTestEconomy,
  createTestStore,
  draft,
  giveCoins,
} from "./test-helpers.ts";

const MAX = Number.MAX_SAFE_INTEGER;

describe("apply", () => {
  test("changes the account and returns the matching event", async () => {
    const { ledger, clock } = createTestEconomy();
    await giveCoins(ledger, "anna", 10);
    clock.time = 2_000;
    const changes: BalanceChange[] = [
      { currency: "coins", amount: -4 },
      { currency: "xp", amount: 2 },
    ];
    const items = [{ itemId: "freeze", quantity: 3 }];
    expect(await ledger.apply(draft("anna", "key", changes, items))).toEqual({
      playerId: "anna",
      isNew: true,
      event: {
        type: "purchase",
        purchaseId: "key",
        productId: "fake",
        id: "entry-2",
        createdAt: 2_000,
        changes,
        items,
        balances: { coins: 6, gems: 0, xp: 2 },
      },
    });
    expect(await ledger.getAccount("anna")).toEqual({
      balances: { coins: 6, gems: 0, xp: 2 },
      items: [{ itemId: "freeze", count: 3 }],
    });
  });

  test("keeps accounts apart", async () => {
    const { ledger } = createTestEconomy();
    await giveCoins(ledger, "anna", 10);
    expect((await ledger.getAccount("ben")).balances.coins).toBe(0);
  });

  test("can spend everything, but not more", async () => {
    const { ledger } = createTestEconomy();
    await ledger.apply(
      draft("anna", "a", [{ currency: "gems", amount: 5 }], [{ itemId: "freeze", quantity: 2 }]),
    );
    const spend = (key: string, gems: number, freezes: number) =>
      ledger.apply(
        draft(
          "anna",
          key,
          [{ currency: "gems", amount: -gems }],
          [{ itemId: "freeze", quantity: -freezes }],
        ),
      );
    await expect(spend("b", 6, 1)).rejects.toMatchObject({
      code: "insufficientFunds",
      playerId: "anna",
    });
    await expect(spend("b", 1, 3)).rejects.toMatchObject({
      code: "insufficientItems",
      playerId: "anna",
    });
    expect((await ledger.getAccount("anna")).balances.gems).toBe(5);
    // The failed attempts did not use up the key.
    expect((await spend("b", 5, 2)).isNew).toBe(true);
    expect(await ledger.getAccount("anna")).toEqual({
      balances: { coins: 0, gems: 0, xp: 0 },
      items: [],
    });
  });

  test("refuses balances and counts that are too large", async () => {
    const { ledger } = createTestEconomy();
    await ledger.apply(
      draft("anna", "a", [{ currency: "xp", amount: MAX }], [{ itemId: "x", quantity: MAX }]),
    );
    await expect(
      ledger.apply(draft("anna", "b", [{ currency: "xp", amount: 1 }])),
    ).rejects.toMatchObject({ code: "overflow" });
    await expect(
      ledger.apply(draft("anna", "c", [], [{ itemId: "x", quantity: MAX }])),
    ).rejects.toMatchObject({ code: "overflow" });
  });

  test.each([
    ["nothing to change", draft("anna", "k", [])],
    ["an amount of 0", draft("anna", "k", [{ currency: "coins", amount: 0 }])],
    ["a fraction", draft("anna", "k", [{ currency: "coins", amount: 0.5 }])],
    ["NaN", draft("anna", "k", [{ currency: "coins", amount: Number.NaN }])],
    ["infinity", draft("anna", "k", [{ currency: "coins", amount: Infinity }])],
    ["an unsafe number", draft("anna", "k", [{ currency: "coins", amount: MAX + 1 }])],
    ["a fractional quantity", draft("anna", "k", [], [{ itemId: "x", quantity: 1.5 }])],
    ["an unknown currency", draft("anna", "k", [{ currency: "euros" as "coins", amount: 1 }])],
    ["an empty item id", draft("anna", "k", [], [{ itemId: "", quantity: 1 }])],
    ["an empty player id", draft("", "k", [{ currency: "coins", amount: 1 }])],
    ["an empty key", draft("anna", "", [{ currency: "coins", amount: 1 }])],
    ["a key with the player id", draft("anna", "for anna", [{ currency: "coins", amount: 1 }])],
    [
      "a currency listed twice",
      draft("anna", "k", [
        { currency: "coins", amount: 1 },
        { currency: "coins", amount: 2 },
      ]),
    ],
    [
      "an item listed twice",
      draft(
        "anna",
        "k",
        [],
        [
          { itemId: "x", quantity: 1 },
          { itemId: "x", quantity: -1 },
        ],
      ),
    ],
  ])("refuses %s", async (_, invalid) => {
    const { ledger } = createTestEconomy();
    await expect(ledger.apply(invalid)).rejects.toMatchObject({ code: "invalid" });
    expect(await ledger.store.transaction((tx) => tx.listEntries("anna"))).toEqual([]);
  });
});

describe("idempotency keys", () => {
  const original = draft(
    "anna",
    "key",
    [
      { currency: "coins", amount: 1 },
      { currency: "xp", amount: 2 },
    ],
    [
      { itemId: "a", quantity: 1 },
      { itemId: "b", quantity: 1 },
    ],
  );

  test("apply a change once, even with simultaneous calls", async () => {
    const { ledger } = createTestEconomy(createBusyStore(() => false));
    const results = await Promise.all(Array.from({ length: 20 }, () => ledger.apply(original)));
    expect(results.filter((result) => result.isNew)).toHaveLength(1);
    expect(new Set(results.map((result) => result.event.id)).size).toBe(1);
    expect((await ledger.getAccount("anna")).balances.coins).toBe(1);
  });

  test("return the original event, even when the player could not pay again", async () => {
    const { ledger, clock } = createTestEconomy();
    await giveCoins(ledger, "anna", 5);
    const spend = draft("anna", "spend", [{ currency: "coins", amount: -5 }]);
    const first = await ledger.apply(spend);
    clock.time += 1;
    expect(await ledger.apply(spend)).toEqual({ ...first, isNew: false });
  });

  test("belong to one player: another one can have the same key", async () => {
    const { ledger, clock } = createTestEconomy();
    const first = await ledger.apply(original);
    clock.time += 1;
    const other = await ledger.apply({ ...original, playerId: "ben" });
    expect(other).toMatchObject({ playerId: "ben", isNew: true, event: { createdAt: 1_001 } });
    expect(await ledger.apply(original)).toEqual({ ...first, isNew: false });
    expect(await ledger.apply({ ...original, playerId: "ben" })).toEqual({
      ...other,
      isNew: false,
    });
    for (const playerId of ["anna", "ben"]) {
      expect((await ledger.getAccount(playerId)).balances.coins).toBe(1);
    }
  });

  test("do not depend on the order of changes", async () => {
    const { ledger } = createTestEconomy();
    await ledger.apply(original);
    const { changes, items } = original.event;
    const reordered = draft("anna", "key", [...changes].reverse(), [...items].reverse());
    expect((await ledger.apply(reordered)).isNew).toBe(false);
  });

  test.each([
    ["reward", { ...original, rewardId: "other" }],
    ["reason", { ...original, event: { ...original.event, reason: "chest" as const } }],
    ["match", { ...original, event: { ...original.event, matchId: "m" } }],
    ["items", { ...original, event: { ...original.event, items: [] } }],
    [
      "amount",
      {
        ...original,
        event: {
          ...original.event,
          changes: [
            { currency: "coins" as const, amount: 1 },
            { currency: "xp" as const, amount: 3 },
          ],
        },
      },
    ],
  ])("cannot be used again for another %s", async (_, changed) => {
    const { ledger } = createTestEconomy();
    await ledger.apply(original);
    await expect(ledger.apply(changed)).rejects.toMatchObject({ code: "conflict" });
    expect((await ledger.getAccount("anna")).balances.coins).toBe(1);
  });

  test("differ whenever their parts differ", () => {
    expect(keyFrom("a", "b:c")).not.toBe(keyFrom("a:b", "c"));
    expect(keyFrom('a","b')).not.toBe(keyFrom("a", "b"));
    expect(() => keyFrom("a", "")).toThrow("empty");
  });
});

describe("applyIn", () => {
  test("undoes every change of the transaction when one fails", async () => {
    const { ledger } = createTestEconomy();
    const both = ledger.store.transaction(async (tx) => {
      await ledger.applyIn(tx, draft("anna", "a", [{ currency: "coins", amount: 5 }]));
      await ledger.applyIn(tx, draft("ben", "b", [{ currency: "coins", amount: -5 }]));
    });
    await expect(both).rejects.toMatchObject({ code: "insufficientFunds", playerId: "ben" });
    expect((await ledger.getAccount("anna")).balances.coins).toBe(0);
  });
});

test("uses the real clock and unique ids by default", async () => {
  const ledger = createLedger({ store: createTestStore() });
  const before = Date.now();
  const a = await ledger.apply(draft("anna", "a", [{ currency: "coins", amount: 1 }]));
  const b = await ledger.apply(draft("anna", "b", [{ currency: "coins", amount: 1 }]));
  expect(a.event.createdAt).toBeGreaterThanOrEqual(before);
  expect(a.event.id).not.toBe(b.event.id);
});
