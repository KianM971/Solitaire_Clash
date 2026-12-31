import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { equippedCosmetics, inventory, ledger, profiles, wallets } from "./schema.ts";
import { createTestDatabase, failure } from "./test-database.ts";

let t: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);

type Entry = typeof ledger.$inferInsert;
const REJECTED = "23001";

async function walletOf(playerId: string) {
  const [wallet] = await t.db.select().from(wallets).where(eq(wallets.playerId, playerId));
  return { coins: wallet?.coins, gems: wallet?.gems, xp: wallet?.xp };
}

type Row = Parameters<typeof t.book>[0];
const add = (row: Row) => t.book(row);

describe("wallets and inventory", () => {
  test("a new profile has an empty wallet", async () => {
    expect(await walletOf(await t.addPlayer())).toEqual({ coins: 0, gems: 0, xp: 0 });
  });

  test("a ledger row changes balances and items", async () => {
    const playerId = await t.addPlayer();
    await t.reward(playerId, { coins: 5_000_000_000, gems: 5, xp: 30 });
    await add({
      playerId,
      type: "purchase",
      purchaseId: randomUUID(),
      productId: "freeze",
      coins: -100,
      items: [
        { itemId: "freeze", quantity: 2 },
        { itemId: "freeze", quantity: 1 },
      ],
    });
    expect(await walletOf(playerId)).toEqual({ coins: 4_999_999_900, gems: 5, xp: 30 });
    const items = await t.db.select().from(inventory).where(eq(inventory.playerId, playerId));
    expect(items).toEqual([{ playerId, itemId: "freeze", quantity: 3 }]);
  });

  test("balances and items never go below zero, and a failed row leaves nothing behind", async () => {
    const playerId = await t.addPlayer();
    const matchId = await t.addMatch(playerId);
    await t.reward(playerId, { coins: 99 });
    const fee = add({ playerId, type: "entryFee", matchId, tableId: "vienna", coins: -100 });
    expect(await failure(fee)).toBe("wallets_coins_not_negative");
    const purchase = { playerId, type: "purchase", purchaseId: "p", productId: "x" } as const;
    expect(await failure(add({ ...purchase, gems: -1 }))).toBe("wallets_gems_not_negative");
    expect(await failure(add({ ...purchase, xp: -1 }))).toBe("wallets_xp_not_negative");
    const useItem = add({ ...purchase, coins: -9, items: [{ itemId: "freeze", quantity: -1 }] });
    expect(await failure(useItem)).toBe("inventory_quantity_not_negative");

    expect(await walletOf(playerId)).toEqual({ coins: 99, gems: 0, xp: 0 });
    expect(await t.db.$count(ledger, eq(ledger.playerId, playerId))).toBe(1);
    expect(await t.db.$count(inventory, eq(inventory.playerId, playerId))).toBe(0);
  });

  test("broken item lists are rejected", async () => {
    const playerId = await t.addPlayer();
    const items = (value: unknown) => t.reward(playerId, { items: value as Entry["items"] });
    expect(await failure(items({ itemId: "a" }))).toBe("ledger_items_is_array");
    expect(await failure(items([{ itemId: "a", quantity: 1.5 }]))).toBe("22P02");
    expect(await failure(items([{ itemId: "a" }]))).toBe("23502");
    expect(await failure(items([{ quantity: 1 }]))).toBe("23502");
  });

  test("direct writes are rejected", async () => {
    const playerId = await t.addPlayer();
    await t.reward(playerId, { items: [{ itemId: "freeze", quantity: 1 }] });
    const writes = [
      t.db.update(wallets).set({ coins: 1 }).where(eq(wallets.playerId, playerId)),
      t.db.delete(wallets).where(eq(wallets.playerId, playerId)),
      t.db.insert(inventory).values({ playerId, itemId: "gold", quantity: 1 }),
      t.db.update(inventory).set({ quantity: 9 }).where(eq(inventory.playerId, playerId)),
      t.db.delete(inventory).where(eq(inventory.playerId, playerId)),
      t.db.execute(sql`truncate wallets`),
    ];
    for (const write of writes) expect(await failure(write)).toBe(REJECTED);
  });

  test("only owned cosmetics can be equipped", async () => {
    const playerId = await t.addPlayer();
    const equip = { playerId, slot: "cardBack", itemId: "diamond" } as const;
    expect(await failure(t.db.insert(equippedCosmetics).values(equip))).toBe(
      "equipped_cosmetics_inventory_fk",
    );
    await t.reward(playerId, { items: [{ itemId: "diamond", quantity: 1 }] });
    await t.db.insert(equippedCosmetics).values(equip);
    await t.reward(playerId, { items: [{ itemId: "face.ivory", quantity: 1 }] });
    await t.db
      .insert(equippedCosmetics)
      .values({ playerId, slot: "cardFace", itemId: "face.ivory" });
  });
});

describe("ledger", () => {
  test("the same key is booked once, also with ON CONFLICT DO NOTHING", async () => {
    const playerId = await t.addPlayer();
    const row = {
      playerId,
      idempotencyKey: randomUUID(),
      type: "rewardGranted",
      reason: "quest",
      coins: 10,
    } as const;
    await add(row);
    expect(await failure(add(row))).toBe("ledger_idempotency_key_unique");
    await t.db
      .insert(ledger)
      .values(await t.withBalances(row))
      .onConflictDoNothing();
    expect((await walletOf(playerId)).coins).toBe(10);
  });

  test("two players can have the same key and purchase id", async () => {
    const purchase = { type: "purchase", purchaseId: "same", productId: "g", gems: 5 } as const;
    for (const playerId of [await t.addPlayer(), await t.addPlayer()]) {
      await add({ ...purchase, playerId, idempotencyKey: "same" });
      expect((await walletOf(playerId)).gems).toBe(5);
      const again = add({ ...purchase, playerId, idempotencyKey: "other" });
      expect(await failure(again)).toBe("ledger_purchase_id_unique");
    }
  });

  test("accounts with the same keys can all be deleted", async () => {
    const players = [await t.addPlayer(), await t.addPlayer()];
    const matchId = await t.addMatch();
    const purchaseId = randomUUID();
    const fee = {
      type: "entryFee",
      idempotencyKey: `fee ${matchId}`,
      matchId,
      tableId: "v",
    } as const;
    const buy = {
      type: "purchase",
      idempotencyKey: purchaseId,
      purchaseId,
      productId: "g",
    } as const;
    const invite = { type: "rewardGranted", reason: "friendInvite", gems: 100 } as const;
    for (const playerId of players) {
      await add({ ...buy, playerId, coins: 7 });
      await add({ ...fee, playerId, coins: -7 });
      await add({ ...invite, idempotencyKey: "friendInvite", playerId });
    }
    for (const playerId of players) await t.deletePlayer(playerId);
    // Nothing was lost, and the next player can use the same keys.
    const kept = await t.db.select().from(ledger).where(eq(ledger.idempotencyKey, purchaseId));
    expect(kept).toMatchObject([
      { playerId: null, coinsAfter: 7 },
      { playerId: null, coinsAfter: 7 },
    ]);
    await add({ ...buy, playerId: await t.addPlayer(), coins: 7 });
    // Without a player there is no unique key, so such a row must not get in.
    expect(await failure(add({ ...buy, playerId: null, coins: 7 }))).toBe("23502");
  });

  test("a row must state the balances and item counts it leads to", async () => {
    const playerId = await t.addPlayer();
    await t.reward(playerId, { coins: 10, items: [{ itemId: "freeze", quantity: 2 }] });
    const row = await t.withBalances({
      playerId,
      type: "purchase",
      purchaseId: "p",
      productId: "g",
      coins: -3,
      xp: 1,
      items: [
        { itemId: "freeze", quantity: 1 },
        { itemId: "shield", quantity: 1 },
      ],
    });
    const itemsAfter = row.itemsAfter ?? [];
    const wrong: [string, Partial<Entry>][] = [
      ["ledger_balances_after", { coinsAfter: 8 }],
      ["ledger_balances_after", { gemsAfter: 1 }],
      ["ledger_balances_after", { xpAfter: 0 }],
      ["ledger_balances_after", { coinsAfter: null }],
      ["ledger_balances_after", { coinsAfter: undefined }],
      ["ledger_items_after", { itemsAfter: null }],
      ["ledger_items_after", { itemsAfter: [] }],
      ["ledger_items_after", { itemsAfter: [{ itemId: "freeze", count: 3 }] }],
      ["ledger_items_after", { itemsAfter: itemsAfter.map((item) => ({ ...item, count: 2 })) }],
      ["ledger_items_after", { itemsAfter: [...itemsAfter, { itemId: "other", count: 0 }] }],
    ];
    for (const [constraint, change] of wrong) {
      const insert = t.db.insert(ledger).values({ ...row, ...change });
      expect(await failure(insert), JSON.stringify(change)).toBe(constraint);
    }
    expect(await walletOf(playerId)).toEqual({ coins: 10, gems: 0, xp: 0 });
    await t.db.insert(ledger).values({ ...row, itemsAfter: itemsAfter.toReversed() });
    expect(await walletOf(playerId)).toEqual({ coins: 7, gems: 0, xp: 1 });
    // The second row was calculated before the first one was booked, like in a lost race.
    const late = { ...row, idempotencyKey: "late", purchaseId: "late" };
    expect(await failure(t.db.insert(ledger).values(late))).toBe("ledger_balances_after");
  });

  test("rows keep the order in which they were booked", async () => {
    const playerId = await t.addPlayer();
    const createdAt = new Date();
    for (const coins of [3, 1, 2]) {
      await add({ playerId, type: "rewardGranted", reason: "quest", coins, createdAt });
    }
    const own = await t.db
      .select({ coins: ledger.coins })
      .from(ledger)
      .where(eq(ledger.playerId, playerId))
      .orderBy(ledger.seq);
    expect(own.map(({ coins }) => coins)).toEqual([3, 1, 2]);
  });

  test("a purchase id is booked once", async () => {
    const playerId = await t.addPlayer();
    const row = { playerId, type: "purchase", purchaseId: randomUUID(), productId: "g" } as const;
    await add({ ...row, gems: 100 });
    expect(await failure(add({ ...row, gems: 100 }))).toBe("ledger_purchase_id_unique");
  });

  test("the friend invite reward is paid once per account", async () => {
    const reward = { type: "rewardGranted", reason: "friendInvite", gems: 100 } as const;
    const playerId = await t.addPlayer();
    await add({ ...reward, playerId });
    expect(await failure(add({ ...reward, playerId }))).toBe("ledger_friend_invite_once");
    await add({ ...reward, playerId: await t.addPlayer() });
    expect((await walletOf(playerId)).gems).toBe(100);
  });

  test("rows cannot be changed or deleted", async () => {
    const playerId = await t.addPlayer();
    await t.reward(playerId, { coins: 10 });
    const own = eq(ledger.playerId, playerId);
    const writes = [
      t.db.update(ledger).set({ coins: 20 }).where(own),
      t.db.update(ledger).set({ playerId: null }).where(own),
      t.db.delete(ledger).where(own),
      t.db.execute(sql`truncate ledger`),
      t.db.execute(sql`truncate profiles cascade`),
    ];
    for (const write of writes) expect(await failure(write)).toBe(REJECTED);
  });

  test("impossible rows are rejected", async () => {
    const playerId = await t.addPlayer();
    const matchId = await t.addMatch(playerId);
    const reward = { playerId, type: "rewardGranted", reason: "quest", coins: 1 } as const;
    const table = { playerId, matchId, tableId: "vienna" };
    const cases: [string, Row][] = [
      ["23502", { ...reward, playerId: null }],
      ["ledger_key_without_player_id", { ...reward, idempotencyKey: `quest:${playerId}` }],
      ["ledger_reason_for_rewards", { ...reward, reason: null }],
      [
        "ledger_reward_id_for_rewards",
        { playerId, type: "purchase", purchaseId: "r", productId: "x", gems: 1, rewardId: "r" },
      ],
      ["ledger_changes_something", { ...reward, coins: 0 }],
      ["ledger_rewards_only_add", { ...reward, coins: -1 }],
      ["ledger_purchase_fields", { playerId, type: "purchase", gems: 1 }],
      ["ledger_table_fields", { ...table, type: "payout", coins: 1, matchId: null }],
      ["ledger_entry_fee_and_payout_are_coins", { ...table, type: "entryFee", coins: 1 }],
      ["ledger_entry_fee_and_payout_are_coins", { ...table, type: "payout", coins: 1, gems: 1 }],
    ];
    for (const [constraint, row] of cases) expect(await failure(add(row))).toBe(constraint);
    expect(await walletOf(playerId)).toEqual({ coins: 0, gems: 0, xp: 0 });
  });

  test("a match with ledger rows cannot be deleted", async () => {
    const playerId = await t.addPlayer();
    const matchId = await t.addMatch(playerId);
    await add({ playerId, type: "payout", matchId, tableId: "vienna", coins: 100 });
    const remove = t.client.query("delete from matches where id = $1", [matchId]);
    expect(await failure(remove)).toBe("ledger_match_id_matches_id_fk");
    expect(await t.db.$count(profiles, eq(profiles.id, playerId))).toBe(1);
  });
});
