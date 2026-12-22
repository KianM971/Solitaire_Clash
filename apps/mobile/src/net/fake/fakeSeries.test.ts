import { NO_TRANSFORM, type SeriesState, type ServerMessages } from "@solitaire-clash/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearingGame, seedNumber } from "../../testing/deals.ts";
import { ghostRaceOptions } from "../ghostRace.ts";
import { BOT_ID, HUMAN_ID } from "./fakeServer.ts";
import { createFakeConnection, type FakeConnectionOptions } from "./fakeTransport.ts";

const LATENCY = 50;
const ROUND_TRIP = 2 * LATENCY;
const START_DELAY = 1000;
const BREAK = 4000;
const GRACE = 6000;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms: number) => vi.advanceTimersByTime(ms);

function start(options: FakeConnectionOptions = {}) {
  const connection = createFakeConnection({
    link: { latencyMs: LATENCY, jitterMs: 0 },
    server: {
      mode: "friend",
      format: "bestOf3",
      seed: seedNumber(1),
      timeLimitMs: null,
      startDelayMs: START_DELAY,
      seriesBreakMs: BREAK,
      reconnectGraceMs: GRACE,
      bot: { enabled: false },
      ...options.server,
    },
  });
  const { transport, server, dev } = connection;
  const received: { [K in keyof ServerMessages]?: ServerMessages[K][] } = {};
  const listen = <K extends keyof ServerMessages>(name: K) => {
    const list: ServerMessages[K][] = [];
    transport.onMessage(name, (payload) => list.push(payload));
    received[name] = list as (typeof received)[K];
    return list;
  };
  const found = listen("matchFound");
  const ends = listen("matchEnd");
  const updates = listen("seriesUpdate");
  const snapshots = listen("reconnect");
  const events = listen("economyEvent");
  const accepted = listen("moveAccepted");
  server.openFriendMatch(0);
  wait(LATENCY + START_DELAY);
  const resign = () => {
    transport.send("resign", {});
    wait(ROUND_TRIP);
  };
  const nextGame = () => wait(BREAK + LATENCY + START_DELAY);
  const drawCards = (count: number) => {
    for (let seq = 0; seq < count; seq++) {
      transport.send("move", { seq, move: { type: "draw" } });
      wait(ROUND_TRIP);
    }
  };
  const opponentGivesUp = () => {
    dev.opponentGivesUp();
    wait(LATENCY);
  };
  const drawnGame = () => {
    dev.forceTimeout();
    wait(LATENCY);
  };
  return {
    ...{ transport, server, dev, found, ends, updates, snapshots, events, accepted },
    ...{ resign, nextGame, drawCards, opponentGivesUp, drawnGame },
  };
}

const score = (series: SeriesState | null | undefined) => series?.wins.map(({ wins }) => wins);
const amounts = (event: ServerMessages["economyEvent"] | undefined) =>
  event?.changes.map(({ currency, amount }) => `${amount} ${currency}`);

describe("fake server: a series", () => {
  it("ignores late messages from an earlier game", () => {
    const series = start();
    series.resign();
    series.nextGame();
    const [first, second] = series.found.map(({ matchId }) => matchId);
    const move = { type: "draw" } as const;
    series.transport.send("move", { seq: 0, move, matchId: first });
    series.transport.send("undo", { seq: 0, matchId: first });
    series.transport.send("resign", { matchId: first });
    wait(ROUND_TRIP);
    expect(series.accepted).toEqual([]);
    expect(series.ends).toHaveLength(1);

    series.transport.send("move", { seq: 0, move, matchId: second });
    series.transport.send("resign", { matchId: second });
    wait(ROUND_TRIP);
    expect(series.accepted).toHaveLength(1);
    expect(series.ends).toHaveLength(2);
  });

  it("is won 2-0, with a break, a new deal and one reward", () => {
    const { seed, moves } = clearingGame();
    const series = start({ server: { seed, transform: NO_TRANSFORM } });
    expect(series.found[0]).toMatchObject({
      format: "bestOf3",
      mode: "friend",
      series: { gameNumber: 1, nextGameAt: null, result: null },
    });
    moves.forEach((move, seq) => {
      series.transport.send("move", { seq, move });
      wait(ROUND_TRIP);
    });
    const [first] = series.ends;
    expect(first).toMatchObject({
      winnerId: HUMAN_ID,
      reason: "cleared",
      series: { result: null },
    });
    expect(score(first?.series)).toEqual([1, 0]);
    expect(first?.series?.nextGameAt).toBe((first?.endedAt ?? 0) + BREAK);
    expect(series.events).toEqual([]);

    series.nextGame();
    const [, second] = series.found;
    expect(second?.matchId).not.toBe(first?.matchId);
    expect(second).toMatchObject({
      result: null,
      undoCount: 0,
      state: { moveCount: 0 },
      series: { gameNumber: 2, nextGameAt: null, seriesId: first?.series?.seriesId },
    });
    expect(second?.state).not.toEqual(series.found[0]?.state);
    series.opponentGivesUp();
    expect(series.ends[1]?.series).toMatchObject({
      nextGameAt: null,
      result: { winnerId: HUMAN_ID, reason: "wins" },
    });
    expect(series.events).toHaveLength(1);
    expect(series.events[0]).toMatchObject({ matchId: second?.matchId });
    expect(amounts(series.events[0])).toEqual(["120 coins", "50 xp"]);
    wait(60_000);
    expect(series.found).toHaveLength(2);
  });

  it("goes to 2-1 when games are given up, and counts moves of all games", () => {
    const series = start();
    series.drawCards(6);
    series.resign();
    series.nextGame();
    series.opponentGivesUp();
    series.nextGame();
    series.drawCards(4);
    series.resign();
    expect(series.ends.map((end) => score(end.series))).toEqual([
      [0, 1],
      [1, 1],
      [1, 2],
    ]);
    expect(series.ends[2]?.series?.result).toEqual({ winnerId: BOT_ID, reason: "wins" });
    // Giving up a game is not a forfeit of the series, so a loser with 10 moves is paid.
    expect(series.events.map(amounts)).toEqual([["30 coins", "25 xp"]]);
    expect(new Set(series.server.seedsForTests()).size).toBe(3);
  });

  it("ends in a draw after 1-1 and a drawn game, and after three drawn games", () => {
    const even = start();
    even.resign();
    even.nextGame();
    even.opponentGivesUp();
    even.nextGame();
    even.drawnGame();
    const level = start();
    for (let game = 0; game < 3; game++) {
      if (game > 0) level.nextGame();
      level.drawnGame();
    }
    for (const series of [even, level]) {
      expect(series.ends).toHaveLength(3);
      expect(series.ends[2]?.series?.result).toEqual({ winnerId: null, reason: "gamesPlayed" });
      expect(series.events.map(amounts)).toEqual([["60 coins", "35 xp"]]);
      wait(60_000);
      expect(series.found).toHaveLength(3);
    }
    expect(level.ends.map((end) => score(end.series))).toEqual(Array(3).fill([0, 0]));
  });

  it("gives the series to whoever has more wins after the third game", () => {
    const series = start();
    series.opponentGivesUp();
    for (let game = 0; game < 2; game++) {
      series.nextGame();
      series.drawnGame();
    }
    expect(series.ends[2]?.series?.result).toEqual({ winnerId: HUMAN_ID, reason: "gamesPlayed" });
  });

  it("is lost by leaving, in a game and between games", () => {
    const during = start();
    during.transport.leave();
    expect(during.server.resultForTests()?.series?.result).toEqual({
      winnerId: BOT_ID,
      reason: "forfeit",
    });

    const opponent = start();
    opponent.dev.opponentLeaves();
    wait(LATENCY);
    expect(opponent.ends[0]).toMatchObject({
      forfeit: { playerId: BOT_ID, kind: "quit" },
      series: { result: { winnerId: HUMAN_ID, reason: "forfeit" } },
    });
    expect(opponent.updates).toEqual([]);

    const between = start();
    between.resign();
    between.dev.opponentLeaves();
    wait(LATENCY);
    expect(between.updates).toEqual([
      expect.objectContaining({
        gameNumber: 1,
        nextGameAt: null,
        result: { winnerId: HUMAN_ID, reason: "forfeit" },
      }),
    ]);
    expect(between.ends).toHaveLength(1);
    expect(between.events.map(amounts)).toEqual([["120 coins", "50 xp"]]);
    wait(60_000);
    expect(between.found).toHaveLength(1);
  });

  it("is lost by staying away past the grace period, without a reward", () => {
    for (const betweenGames of [false, true]) {
      const series = start();
      series.drawCards(12);
      if (betweenGames) series.resign();
      const matchId = series.found[0]?.matchId ?? "";
      series.dev.dropConnection(GRACE + 1000);
      wait(GRACE + 1000);
      series.transport.send("reconnect", { matchId });
      wait(ROUND_TRIP);
      expect(series.snapshots[0]).toMatchObject({
        matchId,
        series: { gameNumber: 1, result: { winnerId: BOT_ID, reason: "forfeit" } },
        result: { series: { result: { reason: "forfeit" } } },
      });
      expect(series.events).toEqual([]);
      expect(series.found).toHaveLength(1);
    }
  });

  it("waits for a disconnected player, who then gets the new game for the old id", () => {
    const series = start();
    series.resign();
    const matchId = series.found[0]?.matchId ?? "";
    wait(BREAK - 1000);
    series.dev.dropConnection(3000);
    wait(3000);
    series.transport.send("reconnect", { matchId: "unknown" });
    series.transport.send("reconnect", { matchId });
    wait(ROUND_TRIP);
    // Like the real server, it repeats the old game first.
    expect(series.found.map((found) => found.series?.gameNumber)).toEqual([1, 1, 2]);
    expect(series.snapshots).toHaveLength(1);
    expect(series.snapshots[0]).toMatchObject({
      matchId: series.found[2]?.matchId,
      result: null,
      series: { gameNumber: 2 },
    });
  });

  it("says when the next game has to wait for the opponent", () => {
    const series = start();
    series.dev.dropOpponent(BREAK + 1500);
    wait(LATENCY);
    series.resign(); // The opponent is away already when the game ends.
    wait(BREAK);
    expect(series.updates).toHaveLength(1);
    const [update] = series.updates;
    expect(update).toMatchObject({ gameNumber: 1, result: null });
    expect(update?.nextGameAt).toBeGreaterThan(series.ends[0]?.series?.nextGameAt ?? 0);
    expect(series.found).toHaveLength(1);
    wait(1500);
    expect(series.found[1]).toMatchObject({ series: { gameNumber: 2, nextGameAt: null } });
  });

  it("does not count if the server stops", () => {
    const series = start();
    series.opponentGivesUp();
    series.dev.stopServer();
    wait(LATENCY);
    expect(series.updates[0]?.result).toEqual({ winnerId: null, reason: "aborted" });
    expect(series.events).toEqual([]);
  });
});

describe("fake server: rewards of a single match", () => {
  const play = (more: FakeConnectionOptions["server"] = {}) =>
    start({ server: { format: "single", ...more } });

  it("pays like the real development server", () => {
    const loser = play();
    loser.drawCards(10);
    loser.dev.clearOpponent(0);
    wait(LATENCY);
    expect(loser.ends[0]).toMatchObject({ winnerId: BOT_ID, series: null });
    expect(loser.events.map(amounts)).toEqual([["10 coins", "10 xp"]]);

    const winner = play({ format: "timeLimit" });
    winner.opponentGivesUp();
    expect(winner.events.map(amounts)).toEqual([["20 coins", "8 xp"]]);
  });

  it("pays nothing for a forfeit, for fewer than 10 kept moves or if the server stopped", () => {
    const forfeit = play();
    forfeit.drawCards(12);
    forfeit.resign();

    const few = play();
    few.drawCards(10);
    few.transport.send("undo", { seq: 10 });
    wait(ROUND_TRIP);
    few.dev.clearOpponent(0);
    wait(LATENCY);

    const stopped = play();
    stopped.dev.stopServer();
    wait(LATENCY);
    expect(stopped.ends[0]).toMatchObject({ winnerId: null, reason: "aborted" });
    for (const match of [forfeit, few, stopped]) {
      expect(match.ends).toHaveLength(1);
      expect(match.events).toEqual([]);
    }
  });

  it("pays nothing for the race against a ghost", () => {
    const { server, transport, dev } = createFakeConnection(ghostRaceOptions());
    const names: string[] = [];
    transport.onMessage("matchEnd", () => names.push("matchEnd"));
    transport.onMessage("economyEvent", () => names.push("economyEvent"));
    server.openFriendMatch(0);
    wait(5000);
    dev.opponentGivesUp();
    wait(1000);
    expect(names).toEqual(["matchEnd"]);
  });
});
