import {
  createDeal,
  MATCH_RULES,
  type MatchFormat,
  type MatchMode,
  type PlayerInfo,
} from "@solitaire-clash/shared";
import { expect, test, vi } from "vitest";
import { Series } from "./series.ts";
import { TEST_SEED, WINNING_MOVES } from "./test-helpers.ts";

const LIMIT = 100_000;
const BREAK = 10_000;

function player(playerId: string): PlayerInfo {
  return { playerId, displayName: playerId, rating: null, title: null, isGhost: false };
}

/** The deal is the same in all these games, because choosing deals is not up to the series. */
function game(number: number, startsAt: number) {
  const endsAt = startsAt + LIMIT;
  return { matchId: `game${number}`, deck: createDeal(TEST_SEED), startsAt, endsAt };
}

function createSeries(format: MatchFormat = "bestOf3", mode: MatchMode = "friend"): Series {
  const players = [player("anna"), player("ben")] as const;
  return new Series({ seriesId: "series", mode, format, players, breakMs: BREAK }, game(1, 0));
}

/** Plays the last game to its end and returns the time. */
function finish(series: Series, winnerId: "anna" | "ben" | null): number {
  const { match } = series;
  let now = match.startsAt + 1_000;
  if (winnerId === null) {
    now = match.startsAt + LIMIT; // Nobody has a card on a foundation.
    match.settle(now);
  } else {
    for (const [seq, move] of WINNING_MOVES.entries()) match.play(winnerId, { seq, move }, now);
  }
  series.countGame(now);
  return now;
}

/** Plays whole games with these winners, one after the other. */
function playGames(series: Series, winners: readonly ("anna" | "ben" | null)[]): void {
  for (const winner of winners) {
    if (series.isBetweenGames) {
      series.startGame(game(series.games.length + 1, series.state?.nextGameAt ?? 0));
    }
    finish(series, winner);
  }
}

const score = (series: Series) => series.state?.wins.map(({ wins }) => wins);

test("a new series has no score and runs its first game", () => {
  expect(createSeries().state).toEqual({
    seriesId: "series",
    gameNumber: 1,
    wins: [
      { playerId: "anna", wins: 0 },
      { playerId: "ben", wins: 0 },
    ],
    nextGameAt: null,
    result: null,
  });
});

test.each([
  ["2-0", ["anna", "anna"], [2, 0], { winnerId: "anna", reason: "wins" }],
  ["2-1", ["anna", "ben", "ben"], [1, 2], { winnerId: "ben", reason: "wins" }],
  ["2-0 with a draw", [null, "ben", "ben"], [0, 2], { winnerId: "ben", reason: "wins" }],
  ["1-0", ["anna", null, null], [1, 0], { winnerId: "anna", reason: "gamesPlayed" }],
  ["0-1", [null, null, "ben"], [0, 1], { winnerId: "ben", reason: "gamesPlayed" }],
  ["1-1", ["anna", null, "ben"], [1, 1], { winnerId: null, reason: "gamesPlayed" }],
  ["0-0", [null, null, null], [0, 0], { winnerId: null, reason: "gamesPlayed" }],
] as const)("a series that ends %s", (_, winners, wins, result) => {
  const series = createSeries();
  playGames(series, winners.slice(0, -1));
  expect(series.result).toBeNull();
  expect(series.isBetweenGames).toBe(true);
  playGames(series, winners.slice(-1));
  expect(score(series)).toEqual(wins);
  expect(series.state).toMatchObject({ gameNumber: winners.length, nextGameAt: null, result });
  expect(() => series.startGame(game(4, 0))).toThrow();
});

test("the break starts with the end of a game, and a game counts only once", () => {
  const series = createSeries();
  const endedAt = finish(series, "anna");
  expect(series.state).toMatchObject({ gameNumber: 1, nextGameAt: endedAt + BREAK });
  series.countGame(endedAt + 5);
  expect(series.state).toMatchObject({ nextGameAt: endedAt + BREAK });
  expect(score(series)).toEqual([1, 0]);
  // The result and a snapshot both have the score with this game.
  expect(series.endMessage()).toMatchObject({ matchId: "game1", series: series.state });
  expect(series.snapshot("ben")).toMatchObject({
    matchId: "game1",
    series: series.state,
    result: series.endMessage(),
  });

  series.startGame(game(2, endedAt + BREAK));
  expect(series.state).toMatchObject({ gameNumber: 2, nextGameAt: null, result: null });
  expect(series.snapshot("ben")).toMatchObject({ matchId: "game2", result: null });
  expect(series.games.map(({ matchId }) => matchId)).toEqual(["game1", "game2"]);
  // The next game is only due after this one.
  expect(() => series.startGame(game(3, 0))).toThrow();
});

test("both players keep their seat in every game", () => {
  const series = createSeries();
  playGames(series, ["ben", null, "anna"]);
  for (const { endMessage } of series.games.map((match) => ({ endMessage: match.endMessage() }))) {
    expect(endMessage?.standings.map(({ playerId }) => playerId)).toEqual(["anna", "ben"]);
  }
  expect(series.state?.wins.map(({ playerId }) => playerId)).toEqual(["anna", "ben"]);
});

test("resigning gives up only the running game", () => {
  const series = createSeries();
  series.match.forfeit("anna", "quit", 5);
  series.countGame(5);
  expect(score(series)).toEqual([0, 1]);
  expect(series.state).toMatchObject({ nextGameAt: 5 + BREAK, result: null });
  expect(series.endMessage()?.forfeit).toEqual({ playerId: "anna", kind: "quit" });
});

test("leaving during a game loses the game and the series, whatever the score", () => {
  const series = createSeries();
  playGames(series, ["anna"]);
  series.startGame(game(2, 20_000));
  // Still in the countdown.
  series.leave("anna", "disconnect", 19_000);
  expect(series.endMessage()).toMatchObject({
    winnerId: "ben",
    reason: "forfeit",
    forfeit: { playerId: "anna", kind: "disconnect" },
    series: { result: { winnerId: "ben", reason: "forfeit" }, nextGameAt: null },
  });
  expect(score(series)).toEqual([1, 1]);

  // The second win comes from leaving, so the reason is still "forfeit".
  const other = createSeries();
  playGames(other, ["ben"]);
  other.startGame(game(2, 20_000));
  other.leave("anna", "quit", 20_001);
  expect(other.state?.result).toEqual({ winnerId: "ben", reason: "forfeit" });
  expect(score(other)).toEqual([0, 2]);
});

test("leaving between games loses the series but not another game", () => {
  const series = createSeries();
  playGames(series, ["anna"]);
  series.leave("anna", "quit", 2_000);
  expect(series.state).toMatchObject({
    gameNumber: 1,
    nextGameAt: null,
    result: { winnerId: "ben", reason: "forfeit" },
  });
  expect(score(series)).toEqual([1, 0]);
  // If both leave, the first one has lost.
  series.leave("ben", "quit", 2_001);
  expect(series.result).toEqual({ winnerId: "ben", reason: "forfeit" });
});

test("a game that was decided before a player left still counts", () => {
  const series = createSeries();
  playGames(series, ["anna", null]);
  series.startGame(game(3, 200_000));
  // The time is up, but the timer has not fired yet.
  series.leave("anna", "quit", 200_000 + LIMIT + 5);
  expect(series.match.result).toMatchObject({ winnerId: null, reason: "timeout" });
  expect(series.result).toEqual({ winnerId: "anna", reason: "gamesPlayed" });
});

test("leaving after the series is over changes nothing", () => {
  const series = createSeries();
  playGames(series, ["anna", "anna"]);
  const { state } = series;
  series.leave("anna", "quit", 90_000);
  series.abort(90_000);
  expect(series.state).toEqual(state);
});

test("the next game waits until the last disconnected player's grace period ends", () => {
  const series = createSeries();
  const due = finish(series, "anna") + BREAK;
  expect(series.waitForPlayers()).toBe(false); // Nobody is away.
  series.match.disconnected("anna", due + 5_000);
  series.match.disconnected("ben", due + 9_000);
  expect(series.waitForPlayers()).toBe(true);
  expect(series.state?.nextGameAt).toBe(due + 9_000);
  expect(series.waitForPlayers()).toBe(false); // No news.
  series.match.reconnected("ben");
  expect(series.waitForPlayers()).toBe(true);
  expect(series.state?.nextGameAt).toBe(due + 5_000);
});

test("a stop of the server ends the series without a result", () => {
  const running = createSeries();
  playGames(running, ["anna"]);
  running.startGame(game(2, 20_000));
  running.abort(21_000);
  const result = { winnerId: null, reason: "aborted" };
  expect(running.endMessage()).toMatchObject({ ...result, series: { result } });
  expect(score(running)).toEqual([1, 0]);

  const between = createSeries();
  playGames(between, ["anna"]);
  between.abort(2_000);
  expect(between.state).toMatchObject({ nextGameAt: null, result });
  expect(between.match.result).toMatchObject({ winnerId: "anna", reason: "cleared" });
});

test("a format with one game ends with it and tells the players nothing about a series", () => {
  const single = createSeries("single");
  finish(single, null);
  expect(single.result).toEqual({ winnerId: null, reason: "gamesPlayed" });
  expect(single.isBetweenGames).toBe(false);
  expect(single.state).toBeNull();
  expect(single.snapshot("anna").series).toBeNull();
  expect(single.endMessage()?.series).toBeNull();
});

test("in a single game, a player who has cleared the deal may leave and still win", () => {
  const penalty = vi.spyOn(MATCH_RULES.friend, "undoPenaltyMs", "get").mockReturnValue(2_000);
  try {
    const single = createSeries("single");
    const { match } = single;
    match.play("anna", { seq: 0, move: { type: "draw" } }, 10);
    match.undo("anna", { seq: 1 }, 10);
    for (const [seq, move] of WINNING_MOVES.entries()) {
      match.play("anna", { seq: seq + 2, move }, 10);
    }
    expect(match.result).toBeNull(); // Ben can still be faster.
    single.leave("anna", "quit", 20);
    expect(single.result).toBeNull();
    match.settle(3_000);
    single.countGame(3_000);
    expect(single.result).toEqual({ winnerId: "anna", reason: "wins" });
  } finally {
    penalty.mockRestore();
  }
});

test("a rematch is allowed only after a real result in an unrated mode", () => {
  for (const [mode, allowed] of [
    ["friend", true],
    ["casual", true],
    ["bestOf3", false],
    ["ranked", false],
  ] as const) {
    const series = createSeries("bestOf3", mode);
    finish(series, "anna");
    expect(series.allowsRematch).toBe(false); // Another game is due.
    series.leave("ben", "quit", 5_000);
    expect(series.allowsRematch, mode).toBe(allowed);
  }
  const aborted = createSeries("single");
  aborted.abort(1_000);
  expect(aborted.allowsRematch).toBe(false);
});
