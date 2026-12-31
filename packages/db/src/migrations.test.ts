import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vitest";
import { countPendingMigrations, migrationsFolder } from "./migrator.ts";
import { cosmeticSlot, ledger, matches, matchPlayers } from "./schema.ts";
import { createEmptyDatabase } from "./test-database.ts";

/** Applies only the first migrations, like a database that was not updated for a while. */
async function migrateFirst(db: Parameters<typeof migrate>[0], count: number): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), "solitaire-clash-migrations-"));
  try {
    cpSync(migrationsFolder, folder, { recursive: true });
    const journalFile = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalFile, "utf8"));
    journal.entries = journal.entries.slice(0, count);
    writeFileSync(journalFile, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: folder });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("a database with rows from before formats and series can be updated", async () => {
  const { client, db } = await createEmptyDatabase();
  await migrateFirst(db, 2);

  const [player, deal, running, ended] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  // Plain SQL, because the schema in the code already has the new columns.
  await client.exec(`
    insert into auth.users (id) values ('${player}');
    insert into profiles (id, display_name) values ('${player}', 'Player');
    insert into deals (id, seed, draw_count, difficulty, solution_length)
      values ('${deal}', '${"a".repeat(64)}', 1, 1, 100);
    insert into matches (id, mode, deal_id, swap_red_suits, swap_black_suits, swap_colors, starts_at)
      values ('${running}', 'friend', '${deal}', true, false, false, now());
    insert into matches (id, mode, deal_id, swap_red_suits, swap_black_suits, swap_colors, starts_at,
      ended_at, end_reason)
      values ('${ended}', 'bestOf3', '${deal}', true, false, false, now(), now(), 'cleared');
    insert into match_players (match_id, seat, player_id, result)
      values ('${running}', 0, '${player}', null), ('${ended}', 0, '${player}', 'win');
    insert into ledger (player_id, idempotency_key, type, reason, items)
      values ('${player}', 'old', 'rewardGranted', 'quest', '[{"itemId": "back.felt", "quantity": 1}]');
    insert into equipped_cosmetics (player_id, slot, item_id)
      values ('${player}', 'cardBack', 'back.felt');
  `);
  const old = await client.query("select * from matches order by id");

  await migrate(db, { migrationsFolder });

  const updated = await client.query("select * from matches order by id");
  const added = { format: "single", series_id: null, game_number: null };
  expect(updated.rows).toEqual(old.rows.map((row) => ({ ...(row as object), ...added })));
  expect(await db.$count(matches)).toBe(2);
  // The old rows can still be changed, so they pass the new checks and triggers.
  await db.update(matches).set({ endedAt: new Date(), endReason: "timeout" });
  await db.update(matchPlayers).set({ playerId: player, result: "draw" });
  const equipped = await client.query("select slot, item_id from equipped_cosmetics");
  expect(equipped.rows).toEqual([{ slot: "cardBack", item_id: "back.felt" }]);
  // Nobody knows the balances of that time, so the old ledger row says so. New rows can follow it.
  const [oldEntry] = await db.select().from(ledger);
  expect(oldEntry).toMatchObject({ rewardId: null, coinsAfter: null, itemsAfter: null });
  await db.insert(ledger).values({
    playerId: player,
    idempotencyKey: "new",
    type: "rewardGranted",
    reason: "quest",
    items: [{ itemId: "back.felt", quantity: 1 }],
    coinsAfter: 0,
    gemsAfter: 0,
    xpAfter: 0,
    itemsAfter: [{ itemId: "back.felt", count: 2 }],
  });
  const slots = await client.query<{ slot: string }>(
    "select unnest(enum_range(null::cosmetic_slot))::text as slot",
  );
  expect(slots.rows.map((row) => row.slot)).toEqual(cosmeticSlot.enumValues);

  // Running it again changes nothing.
  await migrate(db, { migrationsFolder });
  await client.close();
}, 60_000);

test("the server can tell whether migrations are missing", async () => {
  const { client, db } = await createEmptyDatabase();
  const { entries } = JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"),
  );
  expect(await countPendingMigrations(db)).toBe(entries.length);
  await migrateFirst(db, 2);
  expect(await countPendingMigrations(db)).toBe(entries.length - 2);
  await migrate(db, { migrationsFolder });
  expect(await countPendingMigrations(db)).toBe(0);
  // After going back one version, the database knows a migration that the server does not.
  await client.exec(
    "insert into drizzle.__drizzle_migrations (hash, created_at) values ('newer', 9999999999999)",
  );
  expect(await countPendingMigrations(db)).toBe(0);
  await client.close();
}, 60_000);

test("a migration that was skipped is noticed", async () => {
  const { client, db } = await createEmptyDatabase();
  await migrateFirst(db, 2);
  // As if somebody had applied a newer one from an unfinished branch.
  await client.exec(`insert into drizzle.__drizzle_migrations (hash, created_at)
    values ('branch', ${Date.UTC(2100, 0, 1)})`);
  const missing = await countPendingMigrations(db);
  expect(missing).toBeGreaterThan(0);
  await migrate(db, { migrationsFolder });
  expect(await countPendingMigrations(db)).toBe(missing);
  await client.close();
}, 60_000);

test("migrations are in the order of their time, because Drizzle skips older ones", () => {
  const journal = JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"));
  const times: number[] = journal.entries.map(({ when }: { when: number }) => when);
  expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
});
