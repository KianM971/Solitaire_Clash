import { describe, expect, test } from "vitest";
import type { EntryFeeRequest } from "./arcade-tables.ts";
import type { TableOutcome } from "./store.ts";
import { createBusyStore, createTestEconomy, FAKE_CONFIG, giveCoins } from "./test-helpers.ts";

const request: EntryFeeRequest = {
  matchId: "m1",
  tableId: "fakeSmall",
  playerIds: ["anna", "ben"],
};
const annaWins: TableOutcome = { type: "won", winnerId: "anna" };

/** Anna and Ben with 100 coins each. The table costs 47 and the house keeps 9. */
async function setUp() {
  const test = createTestEconomy(createBusyStore(() => false));
  await giveCoins(test.ledger, "anna", 100);
  await giveCoins(test.ledger, "ben", 100);
  const coins = async () => [
    (await test.economy.getAccount("anna")).balances.coins,
    (await test.economy.getAccount("ben")).balances.coins,
  ];
  return { ...test, coins };
}

describe("chargeEntryFees", () => {
  test("charges both players", async () => {
    const { economy, coins } = await setUp();
    const entryFee = {
      type: "entryFee",
      matchId: "m1",
      tableId: "fakeSmall",
      changes: [{ currency: "coins", amount: -47 }],
      items: [],
    };
    expect(await economy.chargeEntryFees(request)).toMatchObject([
      { playerId: "anna", isNew: true, event: entryFee },
      { playerId: "ben", isNew: true, event: entryFee },
    ]);
    expect(await coins()).toEqual([53, 53]);
  });

  test.each([
    ["first", ["poor", "ben"]],
    ["second", ["anna", "poor"]],
  ] as const)("charges nobody if the %s player cannot pay", async (_, playerIds) => {
    const { economy, ledger, coins } = await setUp();
    await giveCoins(ledger, "poor", 46);
    const charging = economy.chargeEntryFees({ ...request, playerIds });
    await expect(charging).rejects.toMatchObject({ code: "insufficientFunds", playerId: "poor" });
    expect(await coins()).toEqual([100, 100]);
    expect((await economy.getAccount("poor")).balances.coins).toBe(46);
    // No match is left behind either.
    await expect(economy.settleTableMatch("m1", { type: "draw" })).rejects.toMatchObject({
      code: "notFound",
    });
  });

  test("charges a match once, whatever the order of the players", async () => {
    const { economy, coins } = await setUp();
    const results = await Promise.all([
      economy.chargeEntryFees(request),
      economy.chargeEntryFees(request),
      economy.chargeEntryFees({ ...request, playerIds: ["ben", "anna"] }),
    ]);
    expect(results.flat().filter(({ isNew }) => isNew)).toHaveLength(2);
    expect(results[2].map(({ playerId }) => playerId)).toEqual(["ben", "anna"]);
    expect(await coins()).toEqual([53, 53]);
  });

  test.each([
    ["another table", { ...request, tableId: "fakeLarge" }],
    ["other players", { ...request, playerIds: ["anna", "cleo"] as const }],
  ])("refuses the same match with %s", async (_, changed) => {
    const { economy, ledger, coins } = await setUp();
    await giveCoins(ledger, "cleo", 1_000);
    await economy.chargeEntryFees(request);
    await expect(economy.chargeEntryFees(changed)).rejects.toMatchObject({ code: "conflict" });
    expect(await coins()).toEqual([53, 53]);
  });

  test("refuses unknown tables, one player twice, and an empty match id", async () => {
    const { economy } = await setUp();
    const codes = [
      [{ ...request, tableId: "constructor" }, "notFound"],
      [{ ...request, playerIds: ["anna", "anna"] }, "invalid"],
      [{ ...request, matchId: "" }, "invalid"],
    ] as const;
    for (const [invalid, code] of codes) {
      await expect(economy.chargeEntryFees(invalid)).rejects.toMatchObject({ code });
    }
  });
});

describe("settleTableMatch", () => {
  test("pays the winner the pot minus the house cut, once", async () => {
    const { economy, coins } = await setUp();
    await economy.chargeEntryFees(request);
    const results = await Promise.all(
      [1, 2, 3].map(() => economy.settleTableMatch("m1", annaWins)),
    );
    expect(results[0]).toMatchObject({
      status: "paid",
      payout: {
        playerId: "anna",
        isNew: true,
        event: {
          type: "payout",
          matchId: "m1",
          tableId: "fakeSmall",
          changes: [{ currency: "coins", amount: 2 * 47 - 9 }],
        },
      },
    });
    expect(results.slice(1)).toMatchObject([
      { status: "paid", payout: { isNew: false } },
      { status: "paid", payout: { isNew: false } },
    ]);
    expect(await coins()).toEqual([100 + 47 - 9, 53]);
  });

  test("pays by the terms the match started with", async () => {
    const { economy, withConfig, coins } = await setUp();
    await economy.chargeEntryFees(request);
    const changed = withConfig({
      ...FAKE_CONFIG,
      tables: { fakeSmall: { entryFee: 5, houseCut: 4 } },
    });
    expect((await changed.chargeEntryFees(request)).map(({ isNew }) => isNew)).toEqual([
      false,
      false,
    ]);
    await withConfig({ ...FAKE_CONFIG, tables: {} }).settleTableMatch("m1", annaWins);
    expect(await coins()).toEqual([100 + 47 - 9, 53]);
  });

  // The owner still has to decide what happens to the fees in these cases.
  test.each<TableOutcome>([{ type: "draw" }, { type: "cancelled" }])(
    "records a $type, moves no coins and says that a decision is missing",
    async (outcome) => {
      const { economy, ledger, coins } = await setUp();
      await economy.chargeEntryFees(request);
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await economy.settleTableMatch("m1", outcome)).toEqual({
          status: "awaitingDecision",
        });
      }
      expect(await coins()).toEqual([53, 53]);
      expect(await ledger.store.transaction((tx) => tx.findTableMatch("m1"))).toMatchObject({
        outcome,
      });
      await expect(economy.settleTableMatch("m1", annaWins)).rejects.toMatchObject({
        code: "conflict",
      });
    },
  );

  test.each<TableOutcome>([
    { type: "won", winnerId: "ben" },
    { type: "draw" },
    { type: "cancelled" },
  ])("refuses the outcome %j after Anna has won", async (outcome) => {
    const { economy, coins } = await setUp();
    await economy.chargeEntryFees(request);
    await economy.settleTableMatch("m1", annaWins);
    await expect(economy.settleTableMatch("m1", outcome)).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await coins()).toEqual([100 + 47 - 9, 53]);
  });

  test("refuses unknown matches and winners who did not play", async () => {
    const { economy } = await setUp();
    await expect(economy.settleTableMatch("m1", annaWins)).rejects.toMatchObject({
      code: "notFound",
    });
    await economy.chargeEntryFees(request);
    const stranger = economy.settleTableMatch("m1", { type: "won", winnerId: "cleo" });
    await expect(stranger).rejects.toMatchObject({ code: "invalid" });
    expect(await economy.settleTableMatch("m1", annaWins)).toMatchObject({ status: "paid" });
  });
});
