/** What happens to matches and rewards when the connection to the database breaks. */
import { randomUUID } from "node:crypto";
import { asc, eq, ledger, matches, matchMoves, matchPlayers, series } from "@solitaire-clash/db";
import {
  type ConnectionLoss,
  createTestDatabase,
  createUnreliableDatabase,
} from "@solitaire-clash/db/test-database";
import type { EconomyEvent, MatchFormat, Move } from "@solitaire-clash/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { MatchRecorder } from "../match/match-recorder.ts";
import { startMatch } from "../match/test-helpers.ts";
import { createDatabaseServices } from "./online-services.ts";
import { createFakeAuth, startOnlineServer, type TestDatabase, useDeals } from "./test-helpers.ts";

const LOSSES: readonly ConnectionLoss[] = ["begin", "beforeCommit", "afterCommit"];
/** Nothing in the logs may look like one of these. */
const SEEDS = Array.from({ length: 12 }, (_, index) => `5eed${index.toString(16)}`.padEnd(64, "0"));

let t: TestDatabase;
let ids: { anna: string; ben: string };
/** Everything that was logged, with all details. */
let log: string[];
const logged = (text: string) => log.filter((line) => line.includes(text));

beforeAll(async () => {
  t = await createTestDatabase();
  await useDeals(t.db, SEEDS);
  vi.spyOn(console, "info").mockImplementation(() => {});
  for (const type of ["warn", "error"] as const) {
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

const matchRow = async (matchId: string) =>
  (await t.db.select().from(matches).where(eq(matches.id, matchId)))[0];
const movesOf = (matchId: string) =>
  t.db.select().from(matchMoves).where(eq(matchMoves.matchId, matchId));
const resultsOf = async (matchId: string) =>
  (
    await t.db
      .select()
      .from(matchPlayers)
      .where(eq(matchPlayers.matchId, matchId))
      .orderBy(asc(matchPlayers.seat))
  ).map(({ playerId, result }) => [playerId, result]);
const ledgerOf = (playerId: string) =>
  t.db.select().from(ledger).where(eq(ledger.playerId, playerId)).orderBy(asc(ledger.seq));

describe.each(LOSSES)("a connection that breaks at '%s'", (loss) => {
  // Each of these is one transaction or query, in this order.
  test.each(["start", "move", "match end", "series end", "reward"])(
    "of the %s costs nothing",
    async (write) => {
      const failing = ["start", "move", "match end", "series end", "reward"].indexOf(write);
      let count = 0;
      const db = createUnreliableDatabase(t.client, () => (count++ === failing ? loss : null));
      const services = createDatabaseServices(db, createFakeAuth(db, ids));
      const paid: EconomyEvent[] = [];
      const recorder = new MatchRecorder({
        services,
        saveRetryMs: 60_000,
        onReward: (_, event) => paid.push(event),
      });
      const [matchId, seriesId] = [randomUUID(), randomUUID()];
      const time = Date.UTC(2027, 0, 1);
      recorder.matchStarted({
        matchId,
        mode: "friend",
        format: "bestOf3",
        seriesId,
        gameNumber: 1,
        playerIds: [ids.anna, ids.ben],
        dealId: await t.addDeal(),
        transform: { swapRedSuits: false, swapBlackSuits: true, swapColors: false },
        startsAt: time,
        endsAt: null,
      });
      recorder.moveAccepted({
        matchId,
        playerId: ids.ben,
        seq: 0,
        move: { type: "draw" },
        playedAt: time,
      });
      recorder.matchEnded({ matchId, winnerId: ids.ben, reason: "forfeit", endedAt: time });
      recorder.seriesEnded({ seriesId, winnerId: ids.ben, reason: "forfeit", endedAt: time });
      await recorder.finish([
        { playerId: ids.ben, reason: "matchPlayed", rewardId: "friend.bestOf3.win", matchId },
      ]);

      expect(count).toBeGreaterThan(5);
      expect(await matchRow(matchId)).toMatchObject({ endReason: "forfeit", seriesId });
      expect(await resultsOf(matchId)).toEqual([
        [ids.anna, "loss"],
        [ids.ben, "win"],
      ]);
      expect(await movesOf(matchId)).toHaveLength(1);
      const [seriesRow] = await t.db.select().from(series).where(eq(series.id, seriesId));
      expect(seriesRow).toMatchObject({ endReason: "forfeit", winnerSeat: 1 });
      // Paid once, and the player is told what the ledger says.
      const entries = await ledgerOf(ids.ben);
      expect(entries).toMatchObject([{ matchId, xp: 50, coins: 0, xpAfter: 50 }]);
      expect(paid).toMatchObject([{ id: entries[0]?.id, matchId, balances: { xp: 50 } }]);
      expect(logged("Could not")).toEqual([]);
      expect(logged("Will try again")).toHaveLength(1);
      expect(log.join()).not.toContain("db.example");
    },
  );

  test.each<MatchFormat>(["single", "bestOf3"])(
    "again and again does not change a real match in the format %s",
    async (format) => {
      let count = 0;
      const db = createUnreliableDatabase(t.client, () => (count++ % 2 === 0 ? loss : null));
      const server = await startOnlineServer(db, ids);
      try {
        const [anna, ben] = await startMatch(server.port, undefined, { format });
        const games = format === "single" ? 1 : 2;
        for (let game = 1; game <= games; game++) {
          await Promise.all([anna.wait("matchFound", game), ben.wait("matchFound", game)]);
          await anna.playAll(draws(game === 1 ? 6 : 4));
          ben.send("resign", {});
          await Promise.all([anna.wait("matchEnd", game), ben.wait("matchEnd", game)]);
        }
        const event = await vi.waitFor(
          () => {
            const [event] = anna.all("economyEvent");
            if (event === undefined) throw new Error("Not paid yet");
            return event;
          },
          { timeout: 15_000 },
        );
        const found = anna.all("matchFound");
        const last = found.at(-1)?.matchId;
        const entries = await ledgerOf(ids.anna);
        expect(entries).toMatchObject([{ id: event.id, matchId: last }]);
        expect(await ledgerOf(ids.ben)).toEqual([]);
        for (const [index, { matchId }] of found.entries()) {
          expect(await matchRow(matchId)).toMatchObject({ endReason: "forfeit" });
          expect(await movesOf(matchId)).toHaveLength(index === 0 ? 6 : 4);
          expect(await resultsOf(matchId)).toEqual([
            [ids.anna, "win"],
            [ids.ben, "loss"],
          ]);
        }
        await anna.sync();
        expect(anna.all("economyEvent")).toHaveLength(1);
        expect(logged("Could not")).toEqual([]);
      } finally {
        await server.stop();
      }
    },
    30_000,
  );
});

test("an outage that never ends does not touch the result or keep the room open", async () => {
  let isOut = false;
  const db = createUnreliableDatabase(t.client, () => (isOut ? "begin" : null));
  const config = {
    reconnectGraceMs: 200,
    rematchWindowMs: 200,
    saveWaitMs: 200,
    saveRetryMs: 3_000,
  };
  const server = await startOnlineServer(db, ids, config);
  let matchId = "";
  try {
    const [anna, ben] = await startMatch(server.port);
    matchId = (await anna.wait("matchFound")).matchId;
    await vi.waitFor(async () => expect(await matchRow(matchId)).toBeDefined(), 5_000);
    isOut = true;
    await anna.playAll(draws(10));
    ben.send("resign", {});
    for (const player of [anna, ben]) {
      expect(await player.wait("matchEnd")).toMatchObject({ matchId, winnerId: ids.anna });
    }
    await vi.waitFor(
      () => expect([anna.closeCodes, ben.closeCodes]).toEqual([[4000], [4000]]),
      5_000,
    );
    await vi.waitFor(() => expect(logged("Did not reward")).toHaveLength(1), { timeout: 10_000 });
    expect(logged("Stopped waiting for the rewards")).toEqual([expect.stringContaining(matchId)]);
    expect(logged("Did not reward")[0]).toContain(
      `player ${ids.anna} for match ${matchId} (friend.single.win)`,
    );
    expect(logged(`Could not save a move of match ${matchId}`)).toHaveLength(1);
    expect(anna.all("economyEvent")).toEqual([]);
    expect(log.join("\n")).not.toMatch(/5eed|db\.example|5432/);
  } finally {
    await server.stop();
  }
  expect(await matchRow(matchId)).toMatchObject({ endedAt: null });
  expect(await ledgerOf(ids.anna)).toEqual([]);
}, 30_000);

test("a match that starts and ends during an outage is saved and paid when it is over", async () => {
  let isOut = false;
  const db = createUnreliableDatabase(t.client, () => (isOut ? "begin" : null));
  const server = await startOnlineServer(db, ids);
  try {
    // Only the deal still comes from the database.
    const { deals } = server.services;
    const take = deals.take.bind(deals);
    deals.take = async (excluded) => {
      const deal = await take(excluded);
      isOut = true;
      return deal;
    };
    const [anna, ben] = await startMatch(server.port);
    const { matchId } = await anna.wait("matchFound");
    await anna.playAll(draws(3));
    ben.send("resign", {});
    await Promise.all([anna.wait("matchEnd"), ben.wait("matchEnd")]);
    expect(await matchRow(matchId)).toBeUndefined();
    isOut = false;
    // The pause before the next attempt can be longer than `wait` allows.
    await vi.waitFor(() => expect(anna.all("economyEvent")).toHaveLength(1), 15_000);
    const event = await anna.wait("economyEvent");
    expect(event).toMatchObject({ matchId, changes: [{ currency: "xp", amount: 20 }] });
    expect(await matchRow(matchId)).toMatchObject({ endReason: "forfeit" });
    expect(await movesOf(matchId)).toHaveLength(3);
  } finally {
    await server.stop();
  }
}, 30_000);

test("a stop of the server still saves and pays what it can", async () => {
  let isOut = false;
  const db = createUnreliableDatabase(t.client, () => (isOut ? "begin" : null));
  const server = await startOnlineServer(db, ids);
  const [anna, ben] = await startMatch(server.port);
  const { matchId } = await anna.wait("matchFound");
  isOut = true;
  await anna.playAll(draws(3));
  ben.send("resign", {});
  await anna.wait("matchEnd");
  const stopping = server.stop();
  await new Promise((resolve) => setTimeout(resolve, 300));
  isOut = false;
  await stopping;
  expect(await matchRow(matchId)).toMatchObject({ endReason: "forfeit" });
  expect(await movesOf(matchId)).toHaveLength(3);
  expect(await ledgerOf(ids.anna)).toMatchObject([{ matchId, xp: 20 }]);
}, 30_000);

test("a match that is slow to save does not hold up the rematch and its reward", async () => {
  const server = await startOnlineServer(t.db, ids);
  const { store } = server.services;
  const save = store.matchEnded.bind(store);
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  store.matchEnded = async (record) => {
    if (++calls === 1) await promise;
    await save(record);
  };
  try {
    const [anna, ben] = await startMatch(server.port);
    ben.send("resign", {});
    const first = await anna.wait("rematchUpdate");
    await ben.wait("rematchUpdate");
    for (const player of [anna, ben]) {
      player.send("rematch", { matchId: first.matchId, wanted: true });
    }
    const second = await anna.wait("matchFound", 2);
    await ben.wait("matchFound", 2);
    ben.send("resign", {});
    expect(await anna.wait("economyEvent")).toMatchObject({ matchId: second.matchId });
    expect(await matchRow(first.matchId)).toMatchObject({ endReason: null });
    release();
    expect(await anna.wait("economyEvent", 2)).toMatchObject({ matchId: first.matchId });
    expect(await matchRow(first.matchId)).toMatchObject({ endReason: "forfeit" });
  } finally {
    release();
    await server.stop();
  }
}, 30_000);
