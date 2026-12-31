/** Deleting an account in every situation, with real rooms and everything in Postgres. */
import { randomUUID } from "node:crypto";
import { asc, eq, ledger, matches, matchPlayers, series } from "@solitaire-clash/db";
import { createTestDatabase } from "@solitaire-clash/db/test-database";
import type { Move } from "@solitaire-clash/shared";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { startMatch, TestPlayer } from "../match/test-helpers.ts";
import { startFakeSupabase } from "../players/fake-supabase.ts";
import { createSupabaseAuth } from "../players/supabase-auth.ts";
import {
  createFakeAuth,
  openAccount,
  startOnlineServer,
  type TestDatabase,
  useDeals,
} from "./test-helpers.ts";

let t: TestDatabase;
/** Anna deletes her account in every test. */
let ids: { anna: string; ben: string };
let log: string[];

beforeAll(async () => {
  t = await createTestDatabase();
  await useDeals(
    t.db,
    ["a", "b", "c", "d", "e"].map((digit) => digit.repeat(64)),
  );
  for (const type of ["info", "warn", "error"] as const) {
    vi.spyOn(console, type).mockImplementation((...parts: unknown[]) => {
      log.push(parts.map((part) => (part instanceof Error ? part.stack : String(part))).join(" "));
    });
  }
}, 60_000);
afterAll(() => t.client.close());
beforeEach(async () => {
  log = [];
  ids = { anna: await t.addPlayer(), ben: await t.addPlayer() };
});

const draws = (count: number): Move[] => Array(count).fill({ type: "draw" });

/** The tables that still name this player anywhere. */
async function tablesNaming(playerId: string): Promise<string[]> {
  const { rows } = await t.client.query<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = 'public' order by tablename",
  );
  const found = await Promise.all(
    rows.map(async ({ name }) => {
      const sql = `select 1 from "${name}" as r where r::text like $1 limit 1`;
      return (await t.client.query(sql, [`%${playerId}%`])).rows.length > 0 ? [name] : [];
    }),
  );
  return found.flat();
}

const seatsOf = async (matchId: string) =>
  (
    await t.db
      .select()
      .from(matchPlayers)
      .where(eq(matchPlayers.matchId, matchId))
      .orderBy(asc(matchPlayers.seat))
  ).map(({ playerId, result }) => [playerId, result]);
const matchRow = async (matchId: string) =>
  (await t.db.select().from(matches).where(eq(matches.id, matchId)))[0];
const ledgerOf = (playerId: string) =>
  t.db.select().from(ledger).where(eq(ledger.playerId, playerId)).orderBy(asc(ledger.seq));

/** Deletes Anna's account in her account room and waits until it is gone. */
async function deleteAnna(port: number): Promise<void> {
  const account = await openAccount(port, "anna");
  await account.wait("account");
  account.room.send("deleteAccount", {});
  await account.wait("accountDeleted");
  await vi.waitFor(() => expect(account.closeCodes).toEqual([4000]));
  expect(account.all("accountError")).toEqual([]);
  expect(await tablesNaming(ids.anna)).toEqual([]);
}

const closed = (player: TestPlayer) =>
  vi.waitFor(() => expect(player.closeCodes).toHaveLength(1), { timeout: 5_000 });

test("while nothing is going on: all data goes, and the old token is worth nothing", async () => {
  const deleteUser = async (id: string) =>
    ((await t.client.query("delete from auth.users where id = $1", [id])).affectedRows ?? 0) > 0;
  const supabase = await startFakeSupabase(deleteUser);
  const start = () => startOnlineServer(t.db, {}, {}, createSupabaseAuth(supabase.settings, 1_500));
  let server = await start();
  try {
    const playerId = randomUUID();
    await t.client.query("insert into auth.users (id) values ($1)", [playerId]);
    const token = supabase.tokenFor(playerId);
    const [phone, tablet] = [
      await openAccount(server.port, "", token),
      await openAccount(server.port, "", token),
    ];
    phone.room.send("claimDaily", {});
    await phone.waitFor({ balances: { coins: 25, gems: 0, xp: 0 } });
    phone.room.send("buyProduct", { purchaseId: "p", productId: "back.candy" });
    await phone.waitFor({ items: [{ itemId: "back.candy", count: 1 }] });
    phone.room.send("equip", { slot: "cardBack", itemId: "back.candy" });
    await vi.waitFor(async () =>
      expect(await tablesNaming(playerId)).toEqual([
        "equipped_cosmetics",
        "inventory",
        "ledger",
        "profiles",
        "wallets",
      ]),
    );

    // Supabase cannot be reached: nothing is lost, and the player can go on and try again.
    for (const [index, problem] of ([500, "hangs"] as const).entries()) {
      supabase.state.deletion = problem;
      phone.room.send("deleteAccount", {});
      expect(await phone.wait("accountError", index + 1)).toEqual({
        request: "deleteAccount",
        reason: "internal",
      });
    }
    expect(await tablesNaming(playerId)).toHaveLength(5);
    const between = await openAccount(server.port, "", token);
    await between.waitFor({ items: [{ itemId: "back.candy", count: 1 }] });
    await between.room.leave();
    expect(phone.closeCodes).toEqual([]);

    // Supabase deletes the user, but its answer is lost. Two devices ask at once.
    supabase.state.deletion = "lost";
    const calls = supabase.deletions.length;
    phone.room.send("deleteAccount", {});
    tablet.room.send("deleteAccount", {});
    for (const device of [phone, tablet]) {
      await device.wait("accountDeleted");
      await vi.waitFor(() => expect(device.closeCodes).toEqual([4000]));
    }
    expect(supabase.deletions).toHaveLength(calls + 1);
    expect(tablet.all("accountError")).toEqual([]);
    expect(await tablesNaming(playerId)).toEqual([]);

    // The token is still valid. A new server knows nothing but the database.
    const refused = () => openAccount(server.port, "", token);
    await expect(refused()).rejects.toThrow("unauthorized");
    await server.stop();
    server = await start();
    await expect(refused()).rejects.toThrow("unauthorized");
    expect(await tablesNaming(playerId)).toEqual([]);
    expect(log.join("\n")).not.toContain(token);
    expect(log.join("\n")).not.toContain(supabase.settings.secretKey);
  } finally {
    await server.stop();
    await supabase.stop();
  }
});

test.each([true, false])(
  "during a match, still connected: %s. The opponent wins, is paid and keeps the history",
  async (isConnected) => {
    const { port, stop } = await startOnlineServer(t.db, ids);
    try {
      const [anna, ben] = await startMatch(port);
      const { matchId } = await ben.wait("matchFound");
      await anna.playAll(draws(12));
      if (!isConnected) {
        await anna.loseConnection();
        await vi.waitFor(() => expect(ben.all("opponentProgress").at(-1)?.connected).toBe(false));
      }
      await deleteAnna(port);
      expect(await ben.wait("matchEnd")).toMatchObject({
        winnerId: ids.ben,
        reason: "forfeit",
        forfeit: { playerId: ids.anna, kind: "quit" },
      });
      expect((await ben.wait("rematchUpdate")).closed).toBe("left");
      expect(await ben.wait("economyEvent")).toMatchObject({ matchId, balances: { xp: 20 } });
      expect(await matchRow(matchId)).toMatchObject({ endReason: "forfeit" });
      expect(await seatsOf(matchId)).toEqual([
        [null, "loss"],
        [ids.ben, "win"],
      ]);
      expect(await ledgerOf(ids.ben)).toHaveLength(1);
      if (isConnected) await closed(anna);
      else await expect(anna.reconnect()).rejects.toThrow();

      // Ben is not held up.
      const next = await TestPlayer.create(port, "ben");
      await next.wait("inviteCreated");
      await expect(TestPlayer.join(port, "anna", next.room.roomId)).rejects.toThrow("unauthorized");
      expect(next.closeCodes).toEqual([]);
      expect(log.filter((line) => line.includes("Could not"))).toEqual([]);
    } finally {
      await stop();
    }
  },
);

test.each(["game", "break"])("during the %s of a Best of 3: the series is lost", async (when) => {
  const { port, stop } = await startOnlineServer(t.db, ids, {
    seriesBreakMs: when === "break" ? 60_000 : 50,
  });
  try {
    const [anna, ben] = await startMatch(port, undefined, { format: "bestOf3" });
    ben.send("resign", {});
    await Promise.all([anna.wait("matchEnd"), ben.wait("matchEnd")]);
    if (when === "game") await Promise.all([anna.wait("matchFound", 2), ben.wait("matchFound", 2)]);
    await deleteAnna(port);
    expect(await ben.wait("economyEvent")).toMatchObject({ balances: { xp: 50 } });
    const games = ben.all("matchFound");
    const [row] = await t.db
      .select()
      .from(series)
      .where(eq(series.id, games[0]?.series?.seriesId as string));
    expect(row).toMatchObject({ endReason: "forfeit", winnerSeat: 1 });
    expect(await Promise.all(games.map(({ matchId }) => seatsOf(matchId)))).toEqual(
      [
        [
          [null, "win"],
          [ids.ben, "loss"],
        ],
        [
          [null, "loss"],
          [ids.ben, "win"],
        ],
      ].slice(0, when === "game" ? 2 : 1),
    );
    await closed(anna);
  } finally {
    await stop();
  }
});

test("while the opponent waits for a rematch: there is none, and the result stays", async () => {
  const { port, stop } = await startOnlineServer(t.db, ids);
  try {
    const [anna, ben] = await startMatch(port);
    const { matchId } = await ben.wait("matchFound");
    ben.send("resign", {});
    await Promise.all([anna.wait("rematchUpdate"), ben.wait("rematchUpdate")]);
    await anna.wait("economyEvent");
    ben.send("rematch", { matchId, wanted: true });
    await anna.wait("rematchUpdate", 2);
    await deleteAnna(port);
    await vi.waitFor(() => expect(ben.all("rematchUpdate").at(-1)?.closed).toBe("left"));
    expect(ben.all("matchFound")).toHaveLength(1);
    expect(await seatsOf(matchId)).toEqual([
      [null, "win"],
      [ids.ben, "loss"],
    ]);
    // The booking stays, but nobody knows whose it was.
    const bookings = await t.db.select().from(ledger).where(eq(ledger.matchId, matchId));
    expect(bookings).toMatchObject([{ playerId: null, xp: 20 }]);
    await closed(anna);
  } finally {
    await stop();
  }
});

test.each([true, false])("with an open invite, still connected: %s", async (isConnected) => {
  const { port, stop } = await startOnlineServer(t.db, ids);
  try {
    const anna = await TestPlayer.create(port, "anna");
    const { code } = await anna.wait("inviteCreated");
    if (!isConnected) await anna.loseConnection();
    await deleteAnna(port);
    await closed(anna);
    await vi.waitFor(() => expect(TestPlayer.join(port, "ben", code)).rejects.toThrow());
  } finally {
    await stop();
  }
});

test.each([
  ["is waited for", 30_000, ["saved", "deleted"]],
  ["holds up the deletion only for a while", 500, ["deleted", "saved"]],
] as const)("a match that is slow to save %s", async (_name, saveWaitMs, order) => {
  const auth = createFakeAuth(t.db, ids);
  const steps: string[] = [];
  const server = await startOnlineServer(
    t.db,
    ids,
    {},
    {
      ...auth,
      async deleteUser(playerId) {
        steps.push("deleted");
        await auth.deleteUser(playerId);
      },
    },
    { saveWaitMs },
  );
  const { store } = server.services;
  const save = store.matchEnded.bind(store);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  store.matchEnded = async (record) => {
    await held;
    await save(record);
    steps.push("saved");
  };
  try {
    const [anna, ben] = await startMatch(server.port);
    const { matchId } = await ben.wait("matchFound");
    const deletion = deleteAnna(server.port);
    await closed(anna);
    if (order[0] === "deleted") await deletion;
    else await new Promise((resolve) => setTimeout(resolve, 300));
    expect(steps).toEqual(order[0] === "deleted" ? ["deleted"] : []);
    expect(ben.all("economyEvent")).toEqual([]);
    release();
    await deletion;
    expect(await ben.wait("economyEvent")).toMatchObject({ matchId });
    expect(steps).toEqual(order);
    expect(await seatsOf(matchId)).toEqual([
      [null, "loss"],
      [ids.ben, "win"],
    ]);
    expect(await tablesNaming(ids.anna)).toEqual([]);
  } finally {
    release();
    await server.stop();
  }
});
