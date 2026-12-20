import { type Currency, createRandom } from "@solitaire-clash/shared";
import { beforeAll, describe, expect, test } from "vitest";
import { EconomyError, type LedgerEntry, type LedgerResult } from "./index.ts";
import { createBusyStore, createTestEconomy, draft, FAKE_CONFIG } from "./test-helpers.ts";

const PLAYERS = ["anna", "ben", "cleo", "dan", "eva"];
const CURRENCIES: readonly Currency[] = ["coins", "gems", "xp"];

/**
 * Sends hundreds of random operations without waiting for each other. Ids come from a small range,
 * so many requests repeat or contradict earlier ones, and prices are high enough that many fail.
 */
async function runRandomOperations(seed: number) {
  const random = createRandom(seed.toString(16).padStart(64, "0"));
  const below = (limit: number) => random() % limit;
  const pick = <T>(list: readonly T[]) => list[below(list.length)] as T;
  const { economy, ledger } = createTestEconomy(createBusyStore(() => below(4) === 0));

  /** A table match, usually with the same players as every other time it is picked. */
  function pickTable() {
    const table = below(30);
    const first = PLAYERS[table % PLAYERS.length] as string;
    const second = PLAYERS[(table + 1) % PLAYERS.length] as string;
    const playerIds = [first, below(8) === 0 ? pick(PLAYERS) : second] as const;
    return { matchId: `table ${table}`, playerIds };
  }

  const operations: (() => Promise<readonly LedgerResult[]>)[] = [
    async () => [
      await economy.grantReward({
        playerId: pick(PLAYERS),
        reason: "matchPlayed",
        rewardId: pick(["fakeWin", "fakeLoss"]),
        matchId: `match ${below(60)}`,
      }),
    ],
    async () => [
      await economy.grantReward({
        playerId: pick(PLAYERS),
        reason: "quest",
        rewardId: "fakeQuest",
        sourceId: `quest ${below(10)}`,
        matchId: null,
      }),
    ],
    async () => [
      await economy.buyProduct({
        playerId: pick(PLAYERS),
        purchaseId: `purchase ${below(30)}`,
        productId: pick(Object.keys(FAKE_CONFIG.products)),
      }),
    ],
    async () => {
      const invite = { inviterId: pick(PLAYERS), invitedId: pick(PLAYERS) };
      const answer = await economy.rewardFriendInvite(invite);
      return answer.status === "rewarded" ? [answer.result] : [];
    },
    // Uses up items, with a key that is sometimes reused for another player.
    async () => [
      await ledger.apply(
        draft(pick(PLAYERS), `use ${below(80)}`, [], [{ itemId: "fakeFreeze", quantity: -4 }]),
      ),
    ],
    async () =>
      economy.chargeEntryFees({
        ...pickTable(),
        tableId: "fakeSmall",
      }),
    async () => {
      const { matchId, playerIds } = pickTable();
      const winnerId = pick(playerIds);
      const outcome =
        below(5) === 0 ? ({ type: "draw" } as const) : ({ type: "won", winnerId } as const);
      const answer = await economy.settleTableMatch(matchId, outcome);
      return answer.status === "paid" ? [answer.payout] : [];
    },
  ];

  const results: LedgerResult[] = [];
  const errors: string[] = [];
  const pending: Promise<void>[] = [];
  for (const player of PLAYERS) {
    results.push(
      await ledger.apply(draft(player, `start ${player}`, [{ currency: "coins", amount: 200 }])),
    );
  }
  for (let count = 0; count < 800; count++) {
    pending.push(
      pick(operations)().then(
        (done) => {
          results.push(...done);
        },
        (error) => {
          // Anything but an expected refusal is a bug.
          if (!(error instanceof EconomyError)) throw error;
          errors.push(error.code);
        },
      ),
    );
    if (below(10) === 0) await pending[below(pending.length)];
  }
  await Promise.all(pending);

  const entries = new Map<string, readonly LedgerEntry[]>();
  for (const player of PLAYERS) {
    entries.set(player, await ledger.store.transaction((tx) => tx.listEntries(player)));
  }
  return { economy, results, errors, entries };
}

describe.each([1, 2, 3, 4, 5])("many simultaneous random operations, seed %i", (seed) => {
  let run: Awaited<ReturnType<typeof runRandomOperations>>;
  beforeAll(async () => {
    run = await runRandomOperations(seed);
  });

  test("cover successes, repeats and refusals", async () => {
    const { results, errors } = run;
    expect(results.some(({ isNew }) => isNew)).toBe(true);
    expect(results.some(({ isNew }) => !isNew)).toBe(true);
    expect(errors).toEqual(
      expect.arrayContaining(["insufficientFunds", "insufficientItems", "conflict", "notFound"]),
    );
  });

  test("keep every balance equal to the sum of the ledger and never negative", async () => {
    const { economy, entries } = run;
    for (const [player, list] of entries) {
      const balances = { coins: 0, gems: 0, xp: 0 };
      const items = new Map<string, number>();
      for (const { event, itemCounts } of list) {
        for (const { currency, amount } of event.changes) balances[currency] += amount;
        expect(event.balances).toEqual(balances);
        for (const currency of CURRENCIES) expect(balances[currency]).toBeGreaterThanOrEqual(0);
        for (const { itemId, quantity } of event.items) {
          items.set(itemId, (items.get(itemId) ?? 0) + quantity);
          expect(itemCounts).toContainEqual({ itemId, count: items.get(itemId) });
          expect(items.get(itemId)).toBeGreaterThanOrEqual(0);
        }
      }
      const account = await economy.getAccount(player);
      expect(account.balances).toEqual(balances);
      expect(new Map(account.items.map(({ itemId, count }) => [itemId, count]))).toEqual(
        new Map([...items].filter(([, count]) => count > 0)),
      );
    }
  });

  test("report every entry as new exactly once", async () => {
    const { results, entries } = run;
    const written = [...entries.values()].flat().map(({ event }) => event.id);
    const reported = results.filter(({ isNew }) => isNew).map(({ event }) => event.id);
    expect(reported.sort()).toEqual(written.sort());
    for (const { event } of results) expect(written).toContain(event.id);
  });

  test("charge tables to both players and pay at most one winner", async () => {
    const { entries } = run;
    const fees = new Map<string, number>();
    const payouts = new Map<string, number>();
    for (const { event } of [...entries.values()].flat()) {
      if (event.type === "entryFee") fees.set(event.matchId, (fees.get(event.matchId) ?? 0) + 1);
      if (event.type === "payout") {
        payouts.set(event.matchId, (payouts.get(event.matchId) ?? 0) + 1);
      }
    }
    expect(payouts.size).toBeGreaterThan(0);
    for (const count of fees.values()) expect(count).toBe(2);
    for (const [matchId, count] of payouts) {
      expect(count).toBe(1);
      expect(fees.has(matchId)).toBe(true);
    }
  });

  test("grant the friend invite once per account", async () => {
    const { entries } = run;
    for (const list of entries.values()) {
      const invites = list.filter(
        ({ event }) => event.type === "rewardGranted" && event.reason === "friendInvite",
      );
      expect(invites.length).toBeLessThanOrEqual(1);
    }
  });
});
