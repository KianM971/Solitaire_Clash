import type { Seed } from "@solitaire-clash/shared";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import {
  SERIES_SEEDS,
  startMatch,
  startTestServer,
  TestPlayer,
  winningMoves,
} from "./test-helpers.ts";

let server: Awaited<ReturnType<typeof startTestServer>>;

beforeAll(async () => {
  // Expected problems would hide real ones in the output.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  server = await startTestServer(
    {
      realTimes: { seriesBreakMs: 10_000, startDelayMs: 3_000 },
      longBreak: { seriesBreakMs: 400 },
      shortGrace: { reconnectGraceMs: 400, rematchWindowMs: 100 },
      // Enough for a busy computer: both the break and the grace period have to be hit.
      graceAfterBreak: { seriesBreakMs: 500, reconnectGraceMs: 1_500 },
      graceInBreak: { reconnectGraceMs: 200, seriesBreakMs: 1_000 },
      countdown: { startDelayMs: 1_000 },
      timed: { timeLimitMs: 150 },
    },
    SERIES_SEEDS,
  );
});

afterAll(() => server.stop());

function startSeries(roomName?: string): Promise<[TestPlayer, TestPlayer]> {
  return startMatch(server.port, roomName, { format: "bestOf3" });
}

/** What was stored about the games these players were told about. */
function history(player: TestPlayer) {
  const matchIds = new Set(player.all("matchFound").map(({ matchId }) => matchId));
  const ofSeries = (record: { readonly matchId: string }) => matchIds.has(record.matchId);
  const { starts, ends } = server.store;
  return { starts: starts.filter(ofSeries), ends: ends.filter(ofSeries) };
}

/** Plays the first moves of a win for the running game, or all of them. */
async function playWin(player: TestPlayer, moveCount?: number): Promise<void> {
  const { matchId } = await player.wait("matchFound");
  const start = server.store.starts.find((record) => record.matchId === matchId);
  const seed = SERIES_SEEDS[Number(start?.dealId.replace("dev-", ""))] as Seed;
  await player.playAll(winningMoves(seed).slice(0, moveCount));
}

const wins = (...[anna, ben]: [number, number]) => [
  { playerId: "guest-anna", wins: anna },
  { playerId: "guest-ben", wins: ben },
];

test("a series won 2-0, with a break and a countdown before each game", async () => {
  const [anna, ben] = await startSeries("longBreak");
  const first = await anna.wait("matchFound");
  const seriesId = first.series?.seriesId;
  expect(first).toMatchObject({
    mode: "friend",
    format: "bestOf3",
    rules: { rated: false, undoPenaltyMs: 0 },
    series: { gameNumber: 1, wins: wins(0, 0), nextGameAt: null, result: null },
  });
  expect(first.endsAt).toBe(first.startsAt + 600_000);

  await playWin(anna);
  const firstEnd = await anna.wait("matchEnd");
  expect(await ben.wait("matchEnd")).toEqual(firstEnd);
  expect(firstEnd).toMatchObject({
    matchId: first.matchId,
    winnerId: "guest-anna",
    reason: "cleared",
    series: { seriesId, gameNumber: 1, wins: wins(1, 0), result: null },
  });
  const nextGameAt = firstEnd.series?.nextGameAt ?? 0;
  expect(Math.abs(nextGameAt - firstEnd.endedAt - 400)).toBeLessThan(50);

  const second = await anna.wait("matchFound", 2);
  expect(Date.now()).toBeGreaterThanOrEqual(nextGameAt - 5);
  expect(second).toMatchObject({
    you: first.you,
    opponents: first.opponents,
    undoCount: 0,
    penaltyMs: 0,
    result: null,
    progress: [{ connected: true, clearedAt: null }],
    series: { seriesId, gameNumber: 2, wins: wins(1, 0), nextGameAt: null, result: null },
  });
  expect(second.state.moveCount).toBe(0);
  expect(second.matchId).not.toBe(first.matchId);
  expect((await ben.wait("matchFound", 2)).state).toEqual(second.state);

  // The opponent must see the progress in the second game too.
  const progressBefore = ben.all("opponentProgress").length;
  await playWin(anna, 40);
  await vi.waitFor(() =>
    expect(ben.all("opponentProgress").length).toBeGreaterThan(progressBefore),
  );
  ben.send("resign", {});
  expect(await ben.wait("matchEnd", 2)).toMatchObject({
    matchId: second.matchId,
    series: {
      gameNumber: 2,
      wins: wins(2, 0),
      nextGameAt: null,
      result: { winnerId: "guest-anna", reason: "wins" },
    },
  });
  expect(anna.all("seriesUpdate")).toEqual([]);
  expect(history(anna).ends).toHaveLength(2);
});

test("the break is 10 seconds, and the next game has the usual countdown", async () => {
  const [anna] = await startSeries("realTimes");
  const { startsAt } = await anna.wait("matchFound");
  expect(startsAt - Date.now()).toBeGreaterThan(2_500);
  anna.send("resign", {});
  const { series } = await anna.wait("matchEnd");
  expect(Math.abs((series?.nextGameAt ?? 0) - Date.now() - 10_000)).toBeLessThan(500);
});

test("a series won 2-1 by resigning, with three different deals and fixed seats", async () => {
  const [anna, ben] = await startSeries();
  for (const [index, loser] of [anna, ben, anna].entries()) {
    await Promise.all([anna.wait("matchFound", index + 1), ben.wait("matchFound", index + 1)]);
    loser.send("resign", {});
    await Promise.all([anna.wait("matchEnd", index + 1), ben.wait("matchEnd", index + 1)]);
  }
  expect(anna.all("matchEnd").map(({ series }) => series?.wins)).toEqual([
    wins(0, 1),
    wins(1, 1),
    wins(1, 2),
  ]);
  const last = await anna.wait("matchEnd");
  expect(last).toMatchObject({ reason: "forfeit", forfeit: { playerId: "guest-anna" } });
  expect(last.series?.result).toEqual({ winnerId: "guest-ben", reason: "wins" });

  const { starts, ends } = history(anna);
  expect(new Set(starts.map(({ dealId }) => dealId)).size).toBe(3);
  expect(starts.map(({ playerIds }) => playerIds)).toEqual(
    Array(3).fill(["guest-anna", "guest-ben"]),
  );
  expect(ends.map(({ winnerId }) => winnerId)).toEqual(["guest-ben", "guest-anna", "guest-ben"]);
});

test("a drawn game counts for nobody, and the third game is the last", async () => {
  const [anna, ben] = await startSeries("timed");
  const end = await anna.wait("matchEnd", 3);
  expect(end).toMatchObject({
    winnerId: null,
    reason: "timeout",
    series: {
      gameNumber: 3,
      wins: wins(0, 0),
      nextGameAt: null,
      result: { winnerId: null, reason: "gamesPlayed" },
    },
  });

  const [carl, dora] = await startSeries("timed");
  carl.send("resign", {});
  expect((await dora.wait("matchEnd", 3)).series).toMatchObject({
    wins: wins(0, 1),
    result: { winnerId: "guest-ben", reason: "gamesPlayed" },
  });
  expect(ben.all("matchFound")).toHaveLength(3);
});

test("the room stays open between games and closes after the series", async () => {
  const [anna, ben] = await startSeries("shortGrace");
  anna.send("resign", {});
  await anna.wait("matchFound", 2);
  // Longer than the time after which a finished room closes.
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(anna.closeCodes).toEqual([]);
  anna.send("resign", {});
  await anna.wait("matchEnd", 2);
  await vi.waitFor(() => expect([anna.closeCodes, ben.closeCodes]).toEqual([[4000], [4000]]));
  expect(anna.all("matchFound")).toHaveLength(2);
  await expect(TestPlayer.join(server.port, "carl", anna.room.roomId)).rejects.toThrow();
});

test("leaving during a game or its countdown loses the series", async () => {
  for (const room of [undefined, "countdown"]) {
    const [anna, ben] = await startSeries(room);
    ben.send("resign", {});
    await ben.wait("matchFound", 2);
    await anna.room.leave();
    expect(await ben.wait("matchEnd", 2)).toMatchObject({
      winnerId: "guest-ben",
      forfeit: { playerId: "guest-anna", kind: "quit" },
      series: { wins: wins(1, 1), result: { winnerId: "guest-ben", reason: "forfeit" } },
    });
    expect(ben.all("seriesUpdate")).toEqual([]);
  }
});

test("leaving between games loses the series, and no other game starts", async () => {
  const [anna, ben] = await startSeries("graceInBreak");
  ben.send("resign", {});
  await ben.wait("matchEnd");
  await anna.room.leave();
  expect(await ben.wait("seriesUpdate")).toMatchObject({
    gameNumber: 1,
    wins: wins(1, 0),
    nextGameAt: null,
    result: { winnerId: "guest-ben", reason: "forfeit" },
  });
  const { matchId } = await ben.wait("matchFound");
  ben.send("reconnect", { matchId });
  expect((await ben.wait("reconnect")).series?.result?.reason).toBe("forfeit");
  await vi.waitFor(() => expect(ben.closeCodes).toEqual([4000]));
  expect(ben.all("matchFound")).toHaveLength(1);
  expect(ben.all("matchEnd")).toHaveLength(1);
});

test("not coming back during a game loses the series", async () => {
  const [anna, ben] = await startSeries("shortGrace");
  await anna.loseConnection();
  expect(await ben.wait("matchEnd")).toMatchObject({
    forfeit: { playerId: "guest-anna", kind: "disconnect" },
    series: { wins: wins(0, 1), result: { winnerId: "guest-ben", reason: "forfeit" } },
  });
});

test("not coming back between games loses the series, also before the next game is due", async () => {
  const [anna, ben] = await startSeries("graceInBreak");
  anna.send("resign", {});
  const { series } = await ben.wait("matchEnd");
  await anna.loseConnection();
  const update = await ben.wait("seriesUpdate");
  expect(update.result).toEqual({ winnerId: "guest-ben", reason: "forfeit" });
  expect(Date.now()).toBeLessThan(series?.nextGameAt ?? 0);
});

test("if both are disconnected, whoever's grace period ends first loses the series", async () => {
  const [anna, ben] = await startSeries("graceAfterBreak");
  const { matchId } = await ben.wait("matchFound");
  anna.send("resign", {});
  await ben.wait("matchEnd");
  await anna.loseConnection();
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  await ben.loseConnection();
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const back = await ben.reconnect();
  back.send("reconnect", { matchId });
  expect((await back.wait("reconnect")).series).toMatchObject({
    gameNumber: 1,
    result: { winnerId: "guest-ben", reason: "forfeit" },
  });
});

test("the next game waits for a disconnected player and starts when they are back", async () => {
  const [anna, ben] = await startSeries();
  const { matchId } = await anna.wait("matchFound");
  // Ben is already away when the game ends.
  await ben.loseConnection();
  await vi.waitFor(() => expect(anna.all("opponentProgress").at(-1)?.connected).toBe(false));
  const { graceEndsAt } = await anna.wait("opponentProgress");
  anna.send("resign", {});
  const update = await anna.wait("seriesUpdate");
  expect(update).toMatchObject({ gameNumber: 1, nextGameAt: graceEndsAt, result: null });
  anna.send("reconnect", { matchId });
  expect((await anna.wait("reconnect")).series).toEqual(update);
  expect(anna.all("matchFound")).toHaveLength(1);

  const back = await ben.reconnect();
  await vi.waitFor(() => expect(back.all("matchFound").at(-1)?.series?.gameNumber).toBe(2));
  expect(await anna.wait("matchFound", 2)).toMatchObject({
    series: { gameNumber: 2, wins: wins(0, 1), nextGameAt: null },
    progress: [{ connected: true, graceEndsAt: null }],
  });
  anna.send("resign", {});
  expect((await anna.wait("matchEnd", 2)).series?.result).toMatchObject({ winnerId: "guest-ben" });
});

test("a player who never comes back while the next game waits loses the series", async () => {
  const [anna, ben] = await startSeries("graceAfterBreak");
  anna.send("resign", {});
  await ben.wait("matchEnd");
  await ben.loseConnection();
  const [waiting, over] = [await anna.wait("seriesUpdate"), await anna.wait("seriesUpdate", 2)];
  expect(waiting.result).toBeNull();
  expect(over.result).toEqual({ winnerId: "guest-anna", reason: "forfeit" });
  expect(anna.all("matchFound")).toHaveLength(1);
});

test("reconnecting works between games and with the ID of any earlier game", async () => {
  const [anna, ben] = await startSeries("longBreak");
  const { matchId } = await ben.wait("matchFound");
  await playWin(ben, 10);
  anna.send("resign", {});
  const end = await ben.wait("matchEnd");
  await ben.loseConnection();
  const between = await ben.reconnect();
  between.send("reconnect", { matchId });
  const last = await between.wait("reconnect");
  expect(last).toMatchObject({ matchId, series: end.series, result: end });

  // The next game starts, and Ben loses the connection again after a few moves.
  const second = await between.wait("matchFound");
  await between.play({ type: "draw" });
  await between.loseConnection();
  const during = await between.reconnect();
  during.send("reconnect", { matchId: "unknown" });
  during.send("reconnect", { matchId });
  const current = await during.wait("reconnect");
  await during.sync();
  expect(during.all("reconnect")).toHaveLength(1);
  expect(current).toMatchObject({
    matchId: second.matchId,
    series: { gameNumber: 2 },
    result: null,
  });
  expect(current.state).toEqual(between.view);
  expect(anna.all("seriesUpdate")).toEqual([]);
});

test("late messages for an old game do not affect the next one", async () => {
  const [anna, ben] = await startSeries("longBreak");
  await playWin(anna, 10);
  ben.send("resign", {});
  await anna.wait("matchEnd");
  const seq = anna.view?.moveCount ?? 0;
  const late = () => {
    anna.send("move", { seq, move: { type: "draw" } });
    anna.send("move", { seq: seq - 1, move: { type: "draw" } });
    anna.send("undo", { seq });
  };
  late();
  anna.send("resign", {});
  await anna.sync();
  // During the break the game that has ended answers.
  expect(anna.all("moveRejected").map(({ reason }) => reason)).toEqual(
    Array(2).fill("matchNotRunning"),
  );

  const { state } = await anna.wait("matchFound", 2);
  late();
  await anna.sync();
  expect(anna.all("moveRejected")).toHaveLength(2);
  expect(anna.view).toEqual(state);
  const { matchId } = await anna.wait("matchFound");
  anna.send("reconnect", { matchId });
  expect(await anna.wait("reconnect")).toMatchObject({
    state,
    result: null,
    series: { gameNumber: 2, wins: wins(1, 0) },
  });
});

test("late messages that name the old game do not affect the next one", async () => {
  const [anna, ben] = await startSeries();
  const { matchId } = await anna.wait("matchFound");
  ben.send("resign", { matchId });
  const { state } = await anna.wait("matchFound", 2);
  anna.send("move", { seq: 0, move: { type: "draw" }, matchId });
  anna.send("undo", { seq: 0, matchId });
  anna.send("resign", { matchId });
  await anna.sync();
  expect(anna.view).toEqual(state);
  expect(anna.all("matchEnd")).toHaveLength(1);
  expect(anna.all("moveRejected")).toEqual([]);
});

test("without an unused deal the series ends without a result, and never repeats a deal", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  const oneDeal = await startTestServer();
  try {
    const [anna, ben] = await startMatch(oneDeal.port, undefined, { format: "bestOf3" });
    ben.send("resign", {});
    expect((await anna.wait("seriesUpdate")).result).toEqual({
      winnerId: null,
      reason: "aborted",
    });
    expect(await anna.wait("error")).toEqual({ reason: "internal", fatal: true });
    await vi.waitFor(() => expect(anna.closeCodes).toHaveLength(1));
    expect(oneDeal.store.starts).toHaveLength(1);
  } finally {
    await oneDeal.stop();
  }
});

test("a stop of the server between games ends the series without a result", async () => {
  const stopping = await startTestServer({ longBreak: { seriesBreakMs: 5_000 } }, SERIES_SEEDS);
  const [anna, ben] = await startMatch(stopping.port, "longBreak", { format: "bestOf3" });
  ben.send("resign", {});
  await anna.wait("matchEnd");
  await stopping.stop();
  expect((await anna.wait("seriesUpdate")).result).toEqual({ winnerId: null, reason: "aborted" });
});
