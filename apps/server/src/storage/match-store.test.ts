import { randomUUID } from "node:crypto";
import { asc, deals, eq, matches, matchMoves, matchPlayers, series } from "@solitaire-clash/db";
import { createTestDatabase } from "@solitaire-clash/db/test-database";
import {
  applyMove,
  createDeal,
  createGame,
  DEAL_TRANSFORMS,
  type Move,
} from "@solitaire-clash/shared";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { createGameServer } from "../index.ts";
import { DEFAULT_MATCH_CONFIG } from "../match/config.ts";
import { createDevEconomy } from "../match/dev-services.ts";
import type { MatchStartRecord, MoveRecord, SeriesEndRecord } from "../match/services.ts";
import { SERIES_SEEDS, startMatch, winningMoves } from "../match/test-helpers.ts";
import { Accounts } from "../players/accounts.ts";
import { createPostgresDeals } from "./deals.ts";
import { PostgresMatchStore } from "./match-store.ts";
import { createPostgresProfiles } from "./profile-store.ts";
import { createFakeAuth, type TestDatabase } from "./test-helpers.ts";

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);
afterAll(() => t.client.close());

const START = Date.UTC(2027, 0, 1, 12, 0, 0, 123);
const transform = { swapRedSuits: true, swapBlackSuits: false, swapColors: true };

async function startRecord(
  playerIds: readonly string[],
  game: { seriesId: string; gameNumber: number } | null = null,
): Promise<MatchStartRecord> {
  return {
    matchId: randomUUID(),
    mode: "friend",
    format: game === null ? "single" : "bestOf3",
    seriesId: game?.seriesId ?? null,
    gameNumber: game?.gameNumber ?? null,
    playerIds,
    dealId: await t.addDeal(),
    transform,
    startsAt: START,
    endsAt: START + 600_000,
  };
}

const matchRow = async (matchId: string) =>
  (await t.db.select().from(matches).where(eq(matches.id, matchId)))[0];
const seriesRow = async (id: string) =>
  (await t.db.select().from(series).where(eq(series.id, id)))[0];
const movesOf = (matchId: string) =>
  t.db
    .select()
    .from(matchMoves)
    .where(eq(matchMoves.matchId, matchId))
    .orderBy(asc(matchMoves.seat), asc(matchMoves.seq));

/** [player id, result] by seat. */
async function seatsOf(matchId: string) {
  const rows = await t.db
    .select()
    .from(matchPlayers)
    .where(eq(matchPlayers.matchId, matchId))
    .orderBy(asc(matchPlayers.seat));
  return rows.map(({ playerId, result }) => [playerId, result]);
}

describe("a single match", () => {
  test("is stored with its players, moves and results", async () => {
    const [anna, ben] = [await t.addPlayer(), await t.addPlayer()];
    const store = new PostgresMatchStore(t.db);
    const record = await startRecord([anna, ben]);
    const { matchId, dealId } = record;
    await store.matchStarted(record);
    const started = {
      id: matchId,
      mode: "friend",
      format: "single",
      seriesId: null,
      gameNumber: null,
      dealId,
      ...transform,
      tableId: null,
      startsAt: new Date(START),
      deadline: new Date(START + 600_000),
      endedAt: null,
      endReason: null,
    };
    expect(await matchRow(matchId)).toEqual(started);
    expect(await seatsOf(matchId)).toEqual([
      [anna, null],
      [ben, null],
    ]);

    const playedAt = START + 5;
    await store.moveAccepted({ matchId, playerId: anna, seq: 0, move: { type: "draw" }, playedAt });
    await store.moveAccepted({ matchId, playerId: ben, seq: 0, move: { type: "draw" }, playedAt });
    await store.moveAccepted({ matchId, playerId: ben, seq: 1, move: { type: "undo" }, playedAt });
    const move = { matchId, playedAt: new Date(playedAt) };
    expect(await movesOf(matchId)).toEqual([
      { ...move, seat: 0, seq: 0, move: { type: "draw" } },
      { ...move, seat: 1, seq: 0, move: { type: "draw" } },
      { ...move, seat: 1, seq: 1, move: { type: "undo" } },
    ]);

    await store.matchEnded({ matchId, winnerId: ben, reason: "forfeit", endedAt: START + 9 });
    const ended = { endedAt: new Date(START + 9), endReason: "forfeit" };
    expect(await matchRow(matchId)).toEqual({ ...started, ...ended });
    expect(await seatsOf(matchId)).toEqual([
      [anna, "loss"],
      [ben, "win"],
    ]);
    // Nothing can change the result any more.
    await expect(
      store.matchEnded({ matchId, winnerId: anna, reason: "forfeit", endedAt: START }),
    ).rejects.toThrow("No running match");
  });

  test("without a winner is a draw for both, and without a time limit has no deadline", async () => {
    const store = new PostgresMatchStore(t.db);
    const players = [await t.addPlayer(), await t.addPlayer()];
    const record = { ...(await startRecord(players)), endsAt: null };
    const { matchId } = record;
    await store.matchStarted(record);
    await store.matchEnded({ matchId, winnerId: null, reason: "timeout", endedAt: START });
    expect(await matchRow(matchId)).toMatchObject({ deadline: null, endReason: "timeout" });
    expect(await seatsOf(matchId)).toEqual(players.map((playerId) => [playerId, "draw"]));
  });

  test("is stored completely or not at all, and later records say why they fail", async () => {
    const store = new PostgresMatchStore(t.db);
    const anna = await t.addPlayer();
    const record = await startRecord([anna, anna], { seriesId: randomUUID(), gameNumber: 1 });
    const { matchId } = record;
    await expect(store.matchStarted(record)).rejects.toThrow("match_players_player_once");
    expect(await matchRow(matchId)).toBeUndefined();
    expect(await seriesRow(record.seriesId as string)).toBeUndefined();
    await expect(
      store.matchEnded({ matchId, winnerId: null, reason: "timeout", endedAt: START }),
    ).rejects.toThrow("No running match");
  });

  test("goes on when a player deletes the account while it runs", async () => {
    const store = new PostgresMatchStore(t.db);
    for (const winner of [0, 1]) {
      const players = [await t.addPlayer(), await t.addPlayer()] as const;
      const [deleted, other] = players;
      const record = await startRecord(players);
      const { matchId } = record;
      await store.matchStarted(record);
      await t.deletePlayer(deleted);
      const move = { matchId, seq: 0, move: { type: "draw" } as const, playedAt: START };
      await store.moveAccepted({ ...move, playerId: deleted });
      await store.moveAccepted({ ...move, playerId: other });
      const winnerId = players[winner] as string;
      await store.matchEnded({ matchId, winnerId, reason: "forfeit", endedAt: START });
      expect((await movesOf(matchId)).map(({ seat }) => seat)).toEqual([0, 1]);
      expect(await seatsOf(matchId)).toEqual([
        [null, winner === 0 ? "win" : "loss"],
        [other, winner === 0 ? "loss" : "win"],
      ]);
    }
  });
});

describe("a Best of 3", () => {
  async function startSeries() {
    const store = new PostgresMatchStore(t.db);
    const players = [await t.addPlayer(), await t.addPlayer()] as [string, string];
    const seriesId = randomUUID();
    const play = async (gameNumber: number, winnerId?: string | null) => {
      const record = await startRecord(players, { seriesId, gameNumber });
      const { matchId } = record;
      await store.matchStarted(record);
      if (winnerId !== undefined) {
        await store.matchEnded({ matchId, winnerId, reason: "cleared", endedAt: START });
      }
      return matchId;
    };
    const end = (winnerId: string | null, reason: SeriesEndRecord["reason"]) =>
      store.seriesEnded({ seriesId, winnerId, reason, endedAt: START + 7 });
    return { players, seriesId, play, end };
  }
  const running = { endedAt: null, endReason: null, winnerSeat: null };

  test("begins with its first game, keeps the seats and ends with its winner's seat", async () => {
    const { players, seriesId, play, end } = await startSeries();
    const [anna, ben] = players;
    const games = [await play(1, anna)];
    expect(await seriesRow(seriesId)).toEqual({ id: seriesId, ...running });
    games.push(await play(2, ben), await play(3, ben));
    for (const [index, matchId] of games.entries()) {
      const game = { format: "bestOf3", seriesId, gameNumber: index + 1 };
      expect(await matchRow(matchId)).toMatchObject(game);
      expect((await seatsOf(matchId)).map(([playerId]) => playerId)).toEqual(players);
    }
    await end(ben, "wins");
    const result = { endedAt: new Date(START + 7), endReason: "wins", winnerSeat: 1 };
    expect(await seriesRow(seriesId)).toEqual({ id: seriesId, ...result });
    await expect(end(anna, "wins")).rejects.toThrow("No running match or series");
  });

  test("can end in a draw", async () => {
    const { seriesId, play, end } = await startSeries();
    for (const gameNumber of [1, 2, 3]) await play(gameNumber, null);
    await end(null, "gamesPlayed");
    expect(await seriesRow(seriesId)).toMatchObject({ endReason: "gamesPlayed", winnerSeat: null });
  });

  test("goes on when a player deletes the account between two games", async () => {
    const { players, seriesId, play, end } = await startSeries();
    const [anna, ben] = players;
    await play(1, anna);
    await t.deletePlayer(anna);
    const second = await play(2, ben);
    expect(await seatsOf(second)).toEqual([
      [null, "loss"],
      [ben, "win"],
    ]);
    await end(ben, "forfeit");
    expect(await seriesRow(seriesId)).toMatchObject({ endReason: "forfeit", winnerSeat: 1 });
  });

  test("that is aborted has no end, and neither has its running game", async () => {
    const { seriesId, play } = await startSeries();
    await play(1, null);
    const matchId = await play(2);
    expect(await matchRow(matchId)).toMatchObject({ endedAt: null, endReason: null });
    expect(await seriesRow(seriesId)).toEqual({ id: seriesId, ...running });
  });
});

describe("a record that is repeated because its answer got lost", () => {
  async function start(game: { seriesId: string; gameNumber: number } | null = null) {
    const store = new PostgresMatchStore(t.db);
    const players = [await t.addPlayer(), await t.addPlayer()] as const;
    const record = await startRecord(players, game);
    await store.matchStarted(record);
    return { store, players, record, matchId: record.matchId };
  }

  test("changes nothing if it is the same, also after a player deleted the account", async () => {
    const seriesId = randomUUID();
    const { store, players, record, matchId } = await start({ seriesId, gameNumber: 1 });
    const [anna, ben] = players;
    const move = { matchId, playerId: ben, seq: 0, playedAt: START } as const;
    const tableauMove = { type: "tableauToTableau", from: 1, to: 2, count: 3 } as const;
    const end = { matchId, winnerId: ben, reason: "cleared", endedAt: START + 5 } as const;
    const seriesEnd = { seriesId, winnerId: ben, reason: "wins", endedAt: START + 6 } as const;
    const everything = async () => [
      await matchRow(matchId),
      await seriesRow(seriesId),
      await movesOf(matchId),
      (await seatsOf(matchId)).map(([, result]) => result),
    ];
    await store.matchStarted(record);
    await t.deletePlayer(anna);
    for (const write of [
      () => store.matchStarted(record),
      () => store.moveAccepted({ ...move, move: tableauMove }),
      () => store.matchEnded(end),
      () => store.seriesEnded(seriesEnd),
    ]) {
      await write();
      const before = await everything();
      await write();
      expect(await everything()).toEqual(before);
    }
    expect(await matchRow(matchId)).toMatchObject({ endReason: "cleared" });
    expect(await seriesRow(seriesId)).toMatchObject({ endReason: "wins", winnerSeat: 1 });
  });

  test("is refused if anything about the start is different", async () => {
    const { store, players, record, matchId } = await start();
    const [anna, ben] = players;
    const before = await matchRow(matchId);
    for (const change of [
      { mode: "casual" },
      { format: "timeLimit" },
      { dealId: await t.addDeal() },
      { transform: { ...transform, swapColors: false } },
      { startsAt: START + 1 },
      { endsAt: null },
      { playerIds: [ben, anna] },
      { playerIds: [anna, await t.addPlayer()] },
      { playerIds: [anna] },
    ] as Partial<MatchStartRecord>[]) {
      await expect(store.matchStarted({ ...record, ...change })).rejects.toThrow(
        `Another match is stored as ${matchId}`,
      );
    }
    expect(await matchRow(matchId)).toEqual(before);
    expect(await seatsOf(matchId)).toEqual([
      [anna, null],
      [ben, null],
    ]);
  });

  test("is refused if it is another game with the same number in the series", async () => {
    const { store, record } = await start({ seriesId: randomUUID(), gameNumber: 1 });
    const other = { ...record, matchId: randomUUID() };
    await expect(store.matchStarted(other)).rejects.toThrow("matches_game_once_per_series");
  });

  test("is refused if it is another move or another result", async () => {
    const seriesId = randomUUID();
    const { store, players, matchId } = await start({ seriesId, gameNumber: 1 });
    const [anna, ben] = players;
    const move = { matchId, playerId: anna, seq: 0, move: { type: "draw" }, playedAt: START };
    await store.moveAccepted(move as MoveRecord);
    for (const change of [{ move: { type: "undo" } }, { playedAt: START + 1 }]) {
      await expect(store.moveAccepted({ ...move, ...change } as MoveRecord)).rejects.toThrow(
        "Another move is stored",
      );
    }
    const end = { matchId, winnerId: ben, reason: "cleared", endedAt: START } as const;
    await store.matchEnded(end);
    for (const change of [
      { winnerId: anna },
      { winnerId: null },
      { reason: "forfeit" as const },
      { endedAt: START + 1 },
    ]) {
      await expect(store.matchEnded({ ...end, ...change })).rejects.toThrow("No running match");
    }
    const seriesEnd = { seriesId, winnerId: ben, reason: "wins", endedAt: START } as const;
    await store.seriesEnded(seriesEnd);
    await expect(store.seriesEnded({ ...seriesEnd, winnerId: anna })).rejects.toThrow("No running");
    expect(await seatsOf(matchId)).toEqual([
      [anna, "loss"],
      [ben, "win"],
    ]);
  });
});

test("forget drops the players of a match, so an aborted one does not stay in memory", async () => {
  const store = new PostgresMatchStore(t.db);
  const anna = await t.addPlayer();
  const record = await startRecord([anna, await t.addPlayer()]);
  await store.matchStarted(record);
  const move = { matchId: record.matchId, playerId: anna, move: { type: "draw" } } as const;
  await store.moveAccepted({ ...move, seq: 0, playedAt: START });
  store.forget([record.matchId]);
  await expect(store.moveAccepted({ ...move, seq: 1, playedAt: START })).rejects.toThrow(
    "No running match",
  );
});

test("the match room records a whole Best of 3, with deals from the pool", async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  await t.db.update(deals).set({ retired: true });
  await t.db.insert(deals).values(
    SERIES_SEEDS.map((seed) => ({
      seed,
      drawCount: 1 as const,
      difficulty: 1,
      solutionLength: 99,
    })),
  );
  const ids: Record<string, string> = { anna: await t.addPlayer(), ben: await t.addPlayer() };
  const services = {
    deals: createPostgresDeals(t.db),
    store: new PostgresMatchStore(t.db),
    economy: createDevEconomy(),
    accounts: new Accounts({
      auth: createFakeAuth(t.db, ids),
      profiles: createPostgresProfiles(t.db),
    }),
  };
  const server = createGameServer(services, {
    ...DEFAULT_MATCH_CONFIG,
    startDelayMs: 0,
    seriesBreakMs: 50,
    progressIntervalMs: 10,
    maxMessagesPerSecond: 10_000,
  });
  await server.listen(0, "127.0.0.1");
  try {
    const address = server.transport.server?.address() as { port: number };
    const [anna, ben] = await startMatch(address.port, undefined, { format: "bestOf3" });
    const played: Move[][] = [];
    for (const game of [1, 2]) {
      const { matchId } = await anna.wait("matchFound", game);
      // The start is saved in the background.
      const stored = await vi.waitFor(async () => {
        const match = await matchRow(matchId);
        if (match === undefined) throw new Error("Not saved yet");
        return match;
      });
      const [deal] = await t.db.select().from(deals).where(eq(deals.id, stored.dealId));
      const moves = winningMoves(deal?.seed as string);
      await ben.wait("matchFound", game);
      if (game === 1) {
        await ben.play({ type: "draw" });
        await ben.undo();
      }
      await anna.playAll(moves);
      await anna.wait("matchEnd", game);
      played.push([...moves]);
    }
    const found = anna.all("matchFound");
    const seriesId = found[0]?.series?.seriesId as string;
    await vi.waitFor(async () => {
      expect(await matchRow(found[1]?.matchId as string)).toMatchObject({ endReason: "cleared" });
    });
    const games = await t.db
      .select()
      .from(matches)
      .where(eq(matches.seriesId, seriesId))
      .orderBy(asc(matches.gameNumber));
    expect(games).toMatchObject(
      found.map(({ matchId, startsAt, endsAt }, index) => ({
        id: matchId,
        mode: "friend",
        format: "bestOf3",
        gameNumber: index + 1,
        startsAt: new Date(startsAt),
        deadline: new Date(endsAt as number),
      })),
    );
    expect(new Set(games.map(({ dealId }) => dealId)).size).toBe(2);
    for (const [index, game] of games.entries()) {
      expect(await seatsOf(game.id)).toEqual([
        [ids.anna, "win"],
        [ids.ben, "loss"],
      ]);
      // What is stored is enough to play the game again, up to the last card.
      const moves = (await movesOf(game.id)).filter(({ seat }) => seat === 0);
      expect(moves.map(({ move }) => move)).toEqual(played[index]);
      const [deal] = await t.db.select().from(deals).where(eq(deals.id, game.dealId));
      const used = DEAL_TRANSFORMS.find(
        (candidate) =>
          candidate.swapRedSuits === game.swapRedSuits &&
          candidate.swapBlackSuits === game.swapBlackSuits &&
          candidate.swapColors === game.swapColors,
      );
      let state = createGame(createDeal(deal?.seed as string, used));
      for (const { move } of moves) {
        const result = applyMove(state, move as Move);
        if (!result.ok) throw new Error(result.reason);
        state = result.state;
      }
      expect(Object.values(state.foundations)).toEqual([13, 13, 13, 13]);
      expect(deal?.useCount).toBe(1);
    }
    const bens = (await movesOf(games[0]?.id as string)).filter(({ seat }) => seat === 1);
    expect(bens.map(({ seq, move }) => [seq, move.type])).toEqual([
      [0, "draw"],
      [1, "undo"],
    ]);
  } finally {
    await server.gracefullyShutdown(false);
  }
});
