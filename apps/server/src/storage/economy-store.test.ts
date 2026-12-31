import { randomUUID } from "node:crypto";
import { type Database, eq, ledger, sql } from "@solitaire-clash/db";
import { createTestDatabase } from "@solitaire-clash/db/test-database";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  createEconomy,
  createLedger,
  type EconomyStore,
  parseEconomyConfig,
} from "../economy/index.ts";
import { FAKE_CONFIG } from "../economy/test-helpers.ts";
import { createPostgresEconomyStore } from "./economy-store.ts";
import { postgresError, type TestDatabase } from "./test-helpers.ts";

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);
afterAll(() => t.client.close());

const DAY_MS = 24 * 60 * 60_000;
const NEW_YEAR = Date.UTC(2027, 0, 1);

const config = parseEconomyConfig({
  ...FAKE_CONFIG,
  products: {
    ...FAKE_CONFIG.products,
    fakeBack: { price: { coins: 7 }, items: { "back.felt": 1 } },
  },
});

/** Everything new, as after a restart. Only the database is the same. */
function startEconomy(store: EconomyStore = createPostgresEconomyStore(t.db)) {
  return createEconomy(config, createLedger({ store }));
}

const winOf = (playerId: string, matchId: string) =>
  ({ playerId, reason: "matchPlayed", rewardId: "fakeWin", matchId }) as const;

test("everything is still there after a restart", async () => {
  const [playerId, other] = [await t.addPlayer(), await t.addPlayer()];
  const matchId = await t.addMatch(playerId, other);
  const purchase = { playerId, purchaseId: randomUUID(), productId: "fakeBack" };

  const before = startEconomy();
  const win = await before.grantReward(winOf(playerId, matchId));
  for (const day of [0, 1]) {
    expect(await before.claimDailyReward(playerId, NEW_YEAR + day * DAY_MS)).toMatchObject({
      status: "claimed",
    });
  }
  const bought = await before.buyCosmetic(purchase);
  await before.equipCosmetic({ playerId, slot: "cardBack", itemId: "back.felt" });
  const account = await before.getAccount(playerId);
  expect(account).toEqual({
    balances: { coins: 11 + 53 + 54 - 7, gems: 0, xp: 7 },
    items: [{ itemId: "back.felt", count: 1 }],
  });

  const after = startEconomy();
  expect(await after.getAccount(playerId)).toEqual(account);
  expect((await after.getEquipped(playerId)).cardBack).toBe("back.felt");
  expect(await after.getDailyReward(playerId, NEW_YEAR + DAY_MS)).toMatchObject({
    day: 3,
    claimable: false,
  });
  // Repeated requests get the original events, with the balances of that time.
  expect(await after.grantReward(winOf(playerId, matchId))).toEqual({ ...win, isNew: false });
  expect(win.event.balances).toEqual({ coins: 11, gems: 0, xp: 7 });
  expect(await after.buyCosmetic(purchase)).toEqual({ ...bought, isNew: false });
  expect(await after.getAccount(playerId)).toEqual(account);
  // The streak goes on.
  expect(await after.claimDailyReward(playerId, NEW_YEAR + 2 * DAY_MS)).toMatchObject({
    result: { event: { changes: [{ currency: "coins", amount: 55 }] } },
  });
});

test("both players of a match get their reward, and keep it when one account is deleted", async () => {
  const [anna, ben] = [await t.addPlayer(), await t.addPlayer()];
  const matchId = await t.addMatch(anna, ben);
  const economy = startEconomy();
  expect((await economy.grantReward(winOf(anna, matchId))).isNew).toBe(true);
  await t.deletePlayer(anna);
  // A reward that comes too late fails without paying anybody.
  await expect(economy.grantReward(winOf(anna, matchId))).rejects.toMatchObject({
    name: "StorageError",
    constraint: "ledger_player_id_profiles_id_fk",
  });
  expect((await economy.grantReward(winOf(ben, matchId))).isNew).toBe(true);
  expect((await economy.getAccount(ben)).balances.coins).toBe(11);
  expect(await t.db.$count(ledger, eq(ledger.matchId, matchId))).toBe(2);
});

describe("a transaction that lost against a simultaneous one", () => {
  /** Undoes the first run like Postgres would, after `rival` was faster. */
  function losingOnce(error: Error, rival: () => Promise<unknown>): EconomyStore {
    let runs = 0;
    return createPostgresEconomyStore({
      async transaction(work, options) {
        const isFirst = ++runs === 1;
        try {
          return await t.db.transaction(async (tx) => {
            const result = await work(tx);
            if (isFirst) throw error;
            return result;
          }, options);
        } catch (problem) {
          if (isFirst) await rival();
          throw problem;
        }
      },
    } as Pick<Database, "transaction"> as Database);
  }

  test.each([
    postgresError("40001"),
    postgresError("40P01"),
    postgresError("23505", "ledger_idempotency_key_unique"),
    postgresError("23505", "ledger_purchase_id_unique"),
  ])("returns the original purchase of the faster one, error %#", async (error) => {
    const playerId = await t.addPlayer();
    await t.reward(playerId, { coins: 10 });
    const purchase = { playerId, purchaseId: randomUUID(), productId: "fakeBack" };
    const rival = startEconomy();
    const slow = startEconomy(losingOnce(error, () => rival.buyCosmetic(purchase)));
    let changes = 0;
    slow.watchAccount(playerId, () => changes++);
    const result = await slow.buyCosmetic(purchase);
    expect(result).toEqual({ ...(await rival.buyCosmetic(purchase)), isNew: false });
    expect((await rival.getAccount(playerId)).balances.coins).toBe(3);
    expect(changes).toBe(0);
  });

  test("gives the friend invite reward once", async () => {
    const [inviterId, invitedId] = [await t.addPlayer(), await t.addPlayer()];
    const rival = startEconomy();
    const error = postgresError("23505", "ledger_friend_invite_once");
    const slow = startEconomy(
      losingOnce(error, () => rival.rewardFriendInvite({ inviterId, invitedId })),
    );
    expect(await slow.rewardFriendInvite({ inviterId, invitedId })).toEqual({
      status: "alreadyRewarded",
    });
    expect((await rival.getAccount(inviterId)).balances.gems).toBe(100);
  });

  test("finds that the coins are gone, and does not try that again", async () => {
    const playerId = await t.addPlayer();
    await t.reward(playerId, { coins: 45 });
    const rival = startEconomy();
    const buy = { playerId, productId: "fakeFreezePack" };
    const slow = startEconomy(
      losingOnce(postgresError("40001"), () =>
        rival.buyProduct({ ...buy, purchaseId: randomUUID() }),
      ),
    );
    await expect(slow.buyProduct({ ...buy, purchaseId: randomUUID() })).rejects.toMatchObject({
      name: "EconomyError",
      code: "insufficientFunds",
      playerId,
    });
    expect((await rival.getAccount(playerId)).balances.coins).toBe(4);
  });
});

test("entries are listed in the order they were added, even if the clock goes back", async () => {
  const playerId = await t.addPlayer();
  const store = createPostgresEconomyStore(t.db);
  const times = [NEW_YEAR + DAY_MS, NEW_YEAR];
  const ledgerOf = createLedger({ store, now: () => times.shift() as number });
  const economy = createEconomy(config, ledgerOf);
  const matchIds = [];
  for (const other of [await t.addPlayer(), await t.addPlayer()]) {
    const matchId = await t.addMatch(playerId, other);
    matchIds.push(matchId);
    await economy.grantReward(winOf(playerId, matchId));
  }
  const entries = await store.transaction((tx) => tx.listEntries(playerId));
  expect(entries.map(({ event }) => "matchId" in event && event.matchId)).toEqual(matchIds);
});

test("Arcade matches with an entry fee are refused, and charge nobody", async () => {
  const playerIds = [await t.addPlayer(), await t.addPlayer()] as const;
  const matchId = await t.addMatch(...playerIds);
  for (const playerId of playerIds) await t.reward(playerId, { coins: 100 });
  const economy = startEconomy();
  const message = "Arcade matches with an entry fee cannot be stored";
  await expect(
    economy.chargeEntryFees({ matchId, tableId: "fakeSmall", playerIds }),
  ).rejects.toThrow(message);
  await expect(economy.settleTableMatch(matchId, { type: "draw" })).rejects.toThrow(message);
  expect((await economy.getAccount(playerIds[0])).balances.coins).toBe(100);
});

test("an entry from before balances were stored is not answered with wrong ones", async () => {
  const playerId = await t.addPlayer();
  await t.db.execute(sql`alter table ledger disable trigger ledger_apply`);
  await t.db
    .insert(ledger)
    .values({ playerId, idempotencyKey: "old", type: "rewardGranted", reason: "quest", xp: 1 });
  await t.db.execute(sql`alter table ledger enable trigger ledger_apply`);
  const read = createPostgresEconomyStore(t.db).transaction((tx) => tx.findEntry(playerId, "old"));
  await expect(read).rejects.toThrow("from before balances were stored");
});
