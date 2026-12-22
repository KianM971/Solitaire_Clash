import {
  type MatchEndMessage,
  type MatchSnapshot,
  type Move,
  NO_TRANSFORM,
  type SeriesState,
  type ServerMessages,
} from "@solitaire-clash/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInviteApi } from "../../net/connect.ts";
import type { ConnectionStatus, MatchTransport } from "../../net/transport.ts";
import { seedNumber } from "../../testing/deals.ts";
import { createMatchClient } from "./matchStore.ts";

const LATENCY = 50;
const ROUND_TRIP = 2 * LATENCY;
const START_DELAY = 1000;
const BREAK = 4000;
const GRACE = 6000;
const draw: Move = { type: "draw" };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A series on the fake server, right after the first countdown. */
async function startSeries() {
  const api = createInviteApi({
    target: { kind: "fake" },
    fake: {
      friendJoinDelayMs: 0,
      connection: {
        server: {
          seed: seedNumber(1),
          transform: NO_TRANSFORM,
          startDelayMs: START_DELAY,
          seriesBreakMs: BREAK,
          reconnectGraceMs: GRACE,
          bot: { enabled: false },
        },
        link: { latencyMs: LATENCY, jitterMs: 0 },
      },
    },
  });
  const { connection } = await api.createInvite({ format: "bestOf3" });
  const { transport, dev } = connection;
  if (dev === null) throw new Error("Expected the fake server");
  const client = createMatchClient(transport, { log: () => {} });
  client.waitForMatch();
  const state = () => client.store.getState();
  const id = () => state().info?.matchId ?? "";
  const wait = (ms: number) => vi.advanceTimersByTime(ms);
  wait(LATENCY + START_DELAY);
  const score = () => state().series?.wins.map(({ wins }) => wins);
  const resign = () => {
    expect(client.resign(id())).toBe(true);
    wait(ROUND_TRIP);
  };
  const nextGame = () => wait(BREAK + LATENCY + START_DELAY);
  return { client, transport, dev, state, id, wait, score, resign, nextGame };
}

describe("a series in the match client", () => {
  it("names the running game in everything that changes it", async () => {
    const match = await startSeries();
    match.resign();
    match.nextGame();
    const send = vi.spyOn(match.transport, "send");
    match.client.play(draw);
    match.wait(ROUND_TRIP);
    match.client.undo();
    match.wait(ROUND_TRIP);
    match.resign();
    for (const name of ["move", "undo", "resign"] as const) {
      const sent = send.mock.calls.filter((call) => call[0] === name).map((call) => call[1]);
      expect(sent).toEqual([expect.objectContaining({ matchId: match.id() })]);
    }
    match.client.dispose();
  });

  it("starts the next game clean", async () => {
    const match = await startSeries();
    expect(match.state()).toMatchObject({ phase: "playing", info: { format: "bestOf3" } });
    const first = match.id();
    match.client.play(draw);
    match.wait(ROUND_TRIP);
    match.dev.rejectNextMove();
    match.client.play(draw);
    match.wait(ROUND_TRIP);
    expect(match.state().lastRejection).not.toBeNull();
    match.client.play(draw); // Still without an answer when the game ends.
    match.resign();
    expect(match.state()).toMatchObject({ phase: "ended", outcome: "loss" });
    expect(match.client.play(draw)).toBe("notRunning");

    match.nextGame();
    expect(match.id()).not.toBe(first);
    expect(match.score()).toEqual([0, 1]);
    expect(match.state()).toMatchObject({
      phase: "playing",
      finished: false,
      result: null,
      outcome: null,
      rewards: [],
      lastRejection: null,
      series: { gameNumber: 2, nextGameAt: null, result: null },
      seriesGames: [{ gameNumber: 1, outcome: "loss" }],
      game: { unconfirmed: [], buffered: [], pendingUndo: null, sentSeqs: [], earlierUndos: 0 },
    });
    expect(match.state().game?.history.state.moveCount).toBe(0);
    expect(match.client.play(draw)).toBe("applied");
    match.wait(ROUND_TRIP);
    expect(match.state().game?.unconfirmed).toEqual([]);
  });

  it("never gives up the next game with an old question", async () => {
    const match = await startSeries();
    const first = match.id();
    match.resign();
    expect(match.client.resign(first)).toBe(false);
    match.nextGame();
    expect(match.client.resign(first)).toBe(false);
    match.wait(ROUND_TRIP);
    expect(match.state().phase).toBe("playing");
  });

  it("has every game and one reward at the end", async () => {
    const match = await startSeries();
    match.resign();
    expect(match.state().rewards).toEqual([]);
    match.nextGame();
    for (let count = 0; count < 10; count++) match.client.play(draw);
    match.wait(ROUND_TRIP);
    match.dev.forceTimeout();
    match.wait(LATENCY);
    expect(match.state().rewards).toEqual([]);
    match.nextGame();
    match.resign();
    expect(match.state()).toMatchObject({
      phase: "ended",
      series: { gameNumber: 3, nextGameAt: null, result: { reason: "wins" } },
    });
    expect(match.state().seriesGames.map(({ outcome }) => outcome)).toEqual([
      "loss",
      "draw",
      "loss",
    ]);
    expect(match.state().rewards).toHaveLength(1);
  });

  it("finds the game that started while it was away, from the old id", async () => {
    const match = await startSeries();
    const first = match.id();
    match.wait(1000);
    match.resign();
    match.wait(BREAK - 1000);
    match.dev.dropConnection(3000);
    match.wait(3000);
    expect(match.id()).toBe(first);
    expect(match.state().restoring).toBe(true);
    // The server waited, and starts the game now. It must not be played before our own answer.
    match.wait(LATENCY);
    expect(match.id()).not.toBe(first);
    expect(match.state()).toMatchObject({ phase: "playing", restoring: true, result: null });
    match.wait(LATENCY);
    expect(match.state()).toMatchObject({ restoring: false, series: { gameNumber: 2 } });
    match.wait(START_DELAY);
    expect(match.client.play(draw)).toBe("applied");
  });

  it("keeps the result and the score after a reconnect between games", async () => {
    const match = await startSeries();
    match.resign();
    const { result } = match.state();
    match.dev.dropConnection(500);
    match.wait(500 + ROUND_TRIP);
    expect(match.state()).toMatchObject({ phase: "ended", restoring: false, outcome: "loss" });
    expect(match.state().result).toBe(result);
    expect(match.state().seriesGames).toHaveLength(1);
    match.nextGame();
    expect(match.state()).toMatchObject({ phase: "playing", series: { gameNumber: 2 } });
  });

  it("hears that the opponent left between games", async () => {
    const match = await startSeries();
    match.resign();
    match.dev.dropOpponent(60_000);
    match.wait(LATENCY);
    expect(match.state().progress[0]?.connected).toBe(false);
    match.wait(BREAK);
    expect(match.state().series?.nextGameAt).toBeGreaterThan(match.client.serverNow());
    match.wait(GRACE);
    expect(match.state()).toMatchObject({
      phase: "ended",
      outcome: "loss", // Of the game, which stays.
      series: { gameNumber: 1, result: { reason: "forfeit" } },
    });
    expect(match.state().rewards).toHaveLength(1);
  });
});

/** Here the test speaks for the server. */
function scripted() {
  const handlers = new Map<string, (payload: never) => void>();
  const sent: string[] = [];
  let changeStatus: (status: ConnectionStatus) => void = () => {};
  const transport: MatchTransport = {
    status: "connected",
    failure: null,
    send: (name) => sent.push(name),
    onMessage: (name, handler) => {
      handlers.set(name, handler as (payload: never) => void);
      return () => {};
    },
    onStatusChange: (handler) => {
      changeStatus = handler;
      return () => {};
    },
    leave: () => {},
  };
  const client = createMatchClient(transport, { log: () => {} });
  client.waitForMatch();
  const receive = <K extends keyof ServerMessages>(name: K, payload: ServerMessages[K]) =>
    handlers.get(name)?.(payload as never);
  const reconnect = () => {
    changeStatus("reconnecting");
    changeStatus("connected");
  };
  return { client, receive, reconnect, sent, state: client.store.getState };
}

describe("messages that come late or twice", () => {
  const player = { displayName: "P", rating: null, title: null, isGhost: false };
  const series = (gameNumber: number, more: Partial<SeriesState> = {}): SeriesState => ({
    seriesId: "s",
    gameNumber,
    wins: [
      { playerId: "a", wins: gameNumber - 1 },
      { playerId: "b", wins: 0 },
    ],
    nextGameAt: null,
    result: null,
    ...more,
  });
  const end = (gameNumber: number): MatchEndMessage => ({
    matchId: `m${gameNumber}`,
    series: { ...series(gameNumber), nextGameAt: 1 },
    winnerId: "a",
    reason: "timeout",
    forfeit: null,
    endedAt: 0,
    standings: [],
    rating: null,
  });
  /** With a real state, from the fake server. */
  async function snapshots() {
    const match = await startSeries();
    const { info, game } = match.state();
    if (info === null || game === null) throw new Error("No game");
    return (gameNumber: number, result: MatchEndMessage | null = null): MatchSnapshot => ({
      ...info,
      matchId: `m${gameNumber}`,
      you: { ...player, playerId: "a" },
      opponents: [{ ...player, playerId: "b" }],
      series: series(gameNumber),
      progress: [],
      state: game.history.state as MatchSnapshot["state"],
      undoCount: 0,
      penaltyMs: 0,
      startsAt: 0,
      result,
    });
  }

  it("cannot bring back or end a game with messages of an earlier one", async () => {
    const snapshot = await snapshots();
    const { receive, state, client } = scripted();
    receive("matchFound", snapshot(1));
    receive("matchEnd", end(1));
    receive("matchFound", snapshot(2));
    client.play(draw);
    const before = state();

    receive("matchEnd", end(1));
    receive("seriesUpdate", series(1, { nextGameAt: 5 }));
    receive("seriesUpdate", { ...series(9), seriesId: "another" });
    receive("matchFound", snapshot(1));
    receive("reconnect", snapshot(1, end(1)));
    // A rejection of a move of the old game names a number that was not sent in this one.
    receive("moveRejected", {
      seq: 7,
      reason: "matchNotRunning",
      state: snapshot(1).state,
      undoCount: 0,
      penaltyMs: 0,
    });
    expect(state()).toEqual(before);
    client.dispose();
  });

  it("keeps everything when the same game is repeated", async () => {
    const snapshot = await snapshots();
    const { receive, reconnect, state, client } = scripted();
    receive("matchFound", snapshot(1));
    receive("matchEnd", end(1));
    receive("matchFound", snapshot(2));
    receive("matchEnd", end(2));
    receive("matchEnd", end(2));
    const { result, seriesGames } = state();
    expect(seriesGames.map(({ gameNumber }) => gameNumber)).toEqual([1, 2]);
    reconnect();
    receive("matchFound", snapshot(2, end(2)));
    const over = { winnerId: "b", reason: "forfeit" } as const;
    receive("reconnect", { ...snapshot(2, end(2)), series: series(2, { result: over }) });
    expect(state()).toMatchObject({ phase: "ended", restoring: false, series: { result: over } });
    expect(state().result).toBe(result);
    expect(state().seriesGames).toBe(seriesGames);
    client.dispose();
  });

  it("does not know the result of a game that ended and was followed by another", async () => {
    const snapshot = await snapshots();
    const { receive, reconnect, state, client, sent } = scripted();
    receive("matchFound", snapshot(1));
    reconnect();
    // The server is at game 2 already, so giving up now would hit that one.
    expect(client.resign("m1")).toBe(false);
    expect(sent).not.toContain("resign");
    receive("reconnect", snapshot(2));
    expect(state()).toMatchObject({ phase: "playing", series: { gameNumber: 2 }, seriesGames: [] });
    client.dispose();
  });
});
