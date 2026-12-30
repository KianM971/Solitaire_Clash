/** The rooms with everything in Postgres, and what is still there after a restart. */
import {
  asc,
  deals,
  eq,
  ledger,
  matches,
  matchMoves,
  matchPlayers,
  series,
} from "@solitaire-clash/db";
import { createTestDatabase } from "@solitaire-clash/db/test-database";
import {
  ACCOUNT_ROOM,
  type AccountServerMessages,
  type AccountSnapshot,
  DEFAULT_COSMETICS,
  type Move,
} from "@solitaire-clash/shared";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import {
  createClient,
  SERIES_SEEDS,
  startMatch,
  type TestPlayer,
  winningMoves,
} from "../match/test-helpers.ts";
import { startOnlineServer, type TestDatabase, useDeals } from "./test-helpers.ts";

let t: TestDatabase;
beforeAll(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  t = await createTestDatabase();
  await useDeals(t.db, SERIES_SEEDS);
}, 60_000);
afterAll(() => t.client.close());

const WAIT = { timeout: 10_000 };
const draws = (count: number): Move[] => Array(count).fill({ type: "draw" });

async function openAccount(port: number, name: string) {
  const room = await createClient(port, name).create(ACCOUNT_ROOM);
  const received: { type: string; message: unknown }[] = [];
  room.onMessage("*", (type, message) => received.push({ type: String(type), message }));
  const all = <T extends keyof AccountServerMessages>(type: T) =>
    received
      .filter((item) => item.type === type)
      .map((item) => item.message) as never as AccountServerMessages[T][];
  const wait = <T extends keyof AccountServerMessages>(type: T, count = 1) =>
    vi.waitFor(() => {
      const messages = all(type);
      if (messages.length < count) throw new Error(`Still waiting for ${type}`);
      return messages.at(-1) as AccountServerMessages[T];
    }, WAIT);
  /** Waits for an account that is like this. */
  const waitFor = (expected: Partial<AccountSnapshot>) =>
    vi.waitFor(() => expect(all("account").at(-1)).toMatchObject(expected), WAIT);
  return { room, all, wait, waitFor };
}

const matchRow = async (matchId: string) =>
  (await t.db.select().from(matches).where(eq(matches.id, matchId)))[0];

/** The history of these games as it is stored. */
async function historyOf(matchIds: readonly string[]) {
  return Promise.all(
    matchIds.map(async (matchId) => ({
      match: await matchRow(matchId),
      seats: await t.db
        .select({ playerId: matchPlayers.playerId, result: matchPlayers.result })
        .from(matchPlayers)
        .where(eq(matchPlayers.matchId, matchId))
        .orderBy(asc(matchPlayers.seat)),
      moves: await t.db
        .select()
        .from(matchMoves)
        .where(eq(matchMoves.matchId, matchId))
        .orderBy(asc(matchMoves.seat), asc(matchMoves.seq)),
    })),
  );
}

async function clearDeal(player: TestPlayer, matchId: string): Promise<void> {
  const row = await vi.waitFor(async () => {
    const row = await matchRow(matchId);
    if (row === undefined) throw new Error("The start is not saved yet");
    return row;
  }, WAIT);
  const [deal] = await t.db.select().from(deals).where(eq(deals.id, row.dealId));
  await player.playAll(winningMoves(deal?.seed as string));
}

const ask = (matchId: string, ...players: TestPlayer[]) => {
  for (const player of players) player.send("rematch", { matchId, wanted: true });
};

test("matches, rewards, purchases and the daily reward are all there after a restart", async () => {
  const ids = { anna: await t.addPlayer(), ben: await t.addPlayer() };
  const { anna: annaId, ben: benId } = ids;
  const win = (winner: string) => [
    { playerId: annaId, result: winner === annaId ? "win" : "loss" },
    { playerId: benId, result: winner === benId ? "win" : "loss" },
  ];
  const before = await startOnlineServer(t.db, ids);

  // A single match: Anna clears the deal. Then a rematch that Ben gives up without a move.
  const [anna, ben] = await startMatch(before.port);
  const single = await anna.wait("matchFound");
  await ben.playAll(draws(10));
  await clearDeal(anna, single.matchId);
  await Promise.all([anna.wait("matchEnd"), ben.wait("matchEnd")]);
  ask(single.matchId, anna, ben);
  const rematch = await anna.wait("matchFound", 2);
  await ben.wait("matchFound", 2);
  ben.send("resign", {});
  await Promise.all([anna.wait("economyEvent", 2), ben.wait("economyEvent")]);

  // A Best of 3 that Ben wins 2:0.
  const [host, friend] = await startMatch(before.port, undefined, { format: "bestOf3" });
  for (const game of [1, 2]) {
    await Promise.all([host.wait("matchFound", game), friend.wait("matchFound", game)]);
    await host.playAll(draws(5));
    host.send("resign", {});
    await Promise.all([host.wait("matchEnd", game), friend.wait("matchEnd", game)]);
  }
  await Promise.all([host.wait("economyEvent"), friend.wait("economyEvent")]);

  // Anna's account.
  const account = await openAccount(before.port, "anna");
  await account.waitFor({ balances: { coins: 0, gems: 0, xp: 20 + 20 + 25 } });
  expect((await account.wait("account")).shop).toHaveLength(10);
  account.room.send("claimDaily", {});
  await account.waitFor({ balances: { coins: 25, gems: 0, xp: 65 } });
  const purchase = { purchaseId: "p1", productId: "back.candy" };
  account.room.send("buyProduct", purchase);
  await account.waitFor({ items: [{ itemId: "back.candy", count: 1 }] });
  account.room.send("equip", { slot: "cardBack", itemId: "back.candy" });
  await account.waitFor({ equipped: { ...DEFAULT_COSMETICS, cardBack: "back.candy" } });
  const lastAccount = await account.wait("account");
  const events = account.all("economyEvent");
  expect(events.map(({ type }) => type)).toEqual(["rewardGranted", "purchase"]);

  // A match that the restart interrupts.
  const [running, opponent] = await startMatch(before.port);
  const aborted = await running.wait("matchFound");
  await opponent.wait("matchFound");
  await running.playAll(draws(3));
  await before.stop();

  const games = host.all("matchFound");
  const matchIds = [single, rematch, ...games, aborted].map(({ matchId }) => matchId);
  const history = await historyOf(matchIds);
  expect(history.map(({ match }) => [match?.format, match?.gameNumber, match?.endReason])).toEqual([
    ["single", null, "cleared"],
    ["single", null, "forfeit"],
    ["bestOf3", 1, "forfeit"],
    ["bestOf3", 2, "forfeit"],
    ["single", null, null],
  ]);
  expect(history.map(({ seats }) => seats)).toEqual([
    win(annaId),
    win(annaId),
    win(benId),
    win(benId),
    [
      { playerId: annaId, result: null },
      { playerId: benId, result: null },
    ],
  ]);
  expect(history[0]?.moves.filter(({ seat }) => seat === 1)).toHaveLength(10);
  expect(history.slice(1).map(({ moves }) => moves.length)).toEqual([0, 5, 5, 3]);
  expect(history[0]?.match?.dealId).not.toBe(history[1]?.match?.dealId);

  const seriesId = games[0]?.series?.seriesId as string;
  expect(history.map(({ match }) => match?.seriesId)).toEqual([
    null,
    null,
    seriesId,
    seriesId,
    null,
  ]);
  const [seriesRow] = await t.db.select().from(series).where(eq(series.id, seriesId));
  expect(seriesRow).toMatchObject({ endReason: "wins", winnerSeat: 1 });

  const ledgerOf = async (playerId: string) =>
    (
      await t.db.select().from(ledger).where(eq(ledger.playerId, playerId)).orderBy(asc(ledger.seq))
    ).map(({ rewardId, productId, matchId, coins, xp }) => [
      rewardId ?? productId,
      matchId,
      coins,
      xp,
    ]);
  const annasLedger = [
    ["friend.single.win", single.matchId, 0, 20],
    ["friend.single.win", rematch.matchId, 0, 20],
    // A series pays with the ID of its last game.
    ["friend.bestOf3.loss", games[1]?.matchId, 0, 25],
    ["login.day1", null, 25, 0],
    ["back.candy", null, -20, 0],
  ];
  const bensLedger = [
    ["friend.single.loss", single.matchId, 0, 10],
    ["friend.bestOf3.win", games[1]?.matchId, 0, 50],
  ];
  expect(await ledgerOf(annaId)).toEqual(annasLedger);
  expect(await ledgerOf(benId)).toEqual(bensLedger);

  // A new server that knows nothing but the database.
  const after = await startOnlineServer(t.db, ids);
  try {
    const again = await openAccount(after.port, "anna");
    const { balances, items, equipped, daily } = await again.wait("account");
    expect({ balances, items, equipped }).toEqual({
      balances: { coins: 5, gems: 0, xp: 65 },
      items: [{ itemId: "back.candy", count: 1 }],
      equipped: { ...DEFAULT_COSMETICS, cardBack: "back.candy" },
    });
    expect(balances).toEqual(lastAccount.balances);
    // Only if midnight has not passed in the meantime.
    if (daily.nextClaimAt === lastAccount.daily.nextClaimAt) {
      expect(daily).toEqual(lastAccount.daily);
      again.room.send("claimDaily", {});
      expect(await again.wait("accountError")).toEqual({
        request: "claimDaily",
        reason: "notClaimable",
      });
    }
    // An app that missed the answer repeats the purchase. It gets the same one and pays nothing.
    again.room.send("buyProduct", purchase);
    expect(await again.wait("economyEvent")).toEqual(events[1]);
    const bens = await openAccount(after.port, "ben");
    await bens.waitFor({ balances: { coins: 0, gems: 0, xp: 60 }, items: [] });

    // The game goes on, and nothing of the past has changed.
    const [first, second] = await startMatch(after.port);
    second.send("resign", {});
    const { balances: next } = await first.wait("economyEvent");
    expect(next).toEqual({ coins: 5, gems: 0, xp: 85 });
    expect(await historyOf(matchIds)).toEqual(history);
    expect((await ledgerOf(annaId)).slice(0, 5)).toEqual(annasLedger);
    expect(await ledgerOf(benId)).toEqual(bensLedger);
  } finally {
    await after.stop();
  }
}, 60_000);

test("a Best of 3 and its rematch are two series, also if one ends between two games", async () => {
  const ids = { anna: await t.addPlayer(), ben: await t.addPlayer() };
  // A room never repeats a deal, so this needs more of them.
  await useDeals(
    t.db,
    ["a", "b", "c", "d", "e"].map((digit) => digit.repeat(64)),
  );
  const { port, stop } = await startOnlineServer(t.db, ids, { seriesBreakMs: 300 });
  try {
    const [anna, ben] = await startMatch(port, undefined, { format: "bestOf3" });
    for (const game of [1, 2]) {
      await Promise.all([anna.wait("matchFound", game), ben.wait("matchFound", game)]);
      ben.send("resign", {});
      await Promise.all([anna.wait("matchEnd", game), ben.wait("matchEnd", game)]);
    }
    const { matchId } = await anna.wait("rematchUpdate");
    await ben.wait("rematchUpdate");
    ask(matchId, anna, ben);
    await Promise.all([anna.wait("matchFound", 3), ben.wait("matchFound", 3)]);
    anna.send("resign", {});
    await Promise.all([anna.wait("matchEnd", 3), ben.wait("matchEnd", 3)]);
    // Ben leads 1:0 and leaves, which loses the series.
    await ben.room.leave();
    await anna.wait("economyEvent", 2);

    const seriesIds = anna.all("matchFound").map((found) => found.series?.seriesId as string);
    expect(seriesIds[0]).toBe(seriesIds[1]);
    expect(seriesIds[2]).not.toBe(seriesIds[0]);
    const rows = await Promise.all(
      seriesIds.map((id) => t.db.select().from(series).where(eq(series.id, id))),
    );
    expect(rows.flat().map(({ endReason, winnerSeat }) => [endReason, winnerSeat])).toEqual([
      ["wins", 0],
      ["wins", 0],
      ["forfeit", 0],
    ]);
    const games = await historyOf(anna.all("matchFound").map((found) => found.matchId));
    expect(games.map(({ match }) => match?.gameNumber)).toEqual([1, 2, 1]);
    expect(games.map(({ seats }) => seats.map(({ result }) => result))).toEqual([
      ["win", "loss"],
      ["win", "loss"],
      ["loss", "win"],
    ]);
  } finally {
    await stop();
  }
}, 30_000);
