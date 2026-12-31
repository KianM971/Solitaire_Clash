import type { MatchEndMessage, SeriesState } from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import {
  breakStatus,
  gameRows,
  gameTitle,
  resignWarning,
  scoreOf,
  seriesOutcome,
  seriesReasonText,
  spokenScore,
} from "./series.ts";

const YOU = "you";
const THEM = "them";

const series = (
  you: number,
  them: number,
  gameNumber = 1,
  result: SeriesState["result"] = null,
): SeriesState => ({
  seriesId: "s",
  gameNumber,
  // The server's order is by seat, so the player can be second.
  wins: [
    { playerId: THEM, wins: them },
    { playerId: YOU, wins: you },
  ],
  nextGameAt: null,
  result,
});

describe("the score", () => {
  it("puts you first, whatever the order", () => {
    expect(scoreOf(series(1, 0), YOU)).toEqual({ you: 1, opponent: 0 });
    expect(spokenScore(series(1, 0, 2), YOU, "Kim")).toBe("Game 2. Score: you 1, Kim 0");
  });
});

describe("the verdict of a series", () => {
  const verdict = (
    winnerId: string | null,
    reason: NonNullable<SeriesState["result"]>["reason"],
  ) => {
    const result = { winnerId, reason };
    return [seriesOutcome(series(0, 0, 1, result), YOU), seriesReasonText(result, YOU, "Kim")];
  };

  it("is the server's, in words", () => {
    expect(seriesOutcome(series(2, 0), YOU)).toBeNull();
    expect(verdict(YOU, "wins")).toEqual(["win", "You won 2 games."]);
    expect(verdict(THEM, "wins")).toEqual(["loss", "Kim won 2 games."]);
    expect(verdict(YOU, "gamesPlayed")).toEqual([
      "win",
      "After the last game, you have more wins.",
    ]);
    expect(verdict(THEM, "gamesPlayed")[1]).toBe("After the last game, Kim has more wins.");
    expect(verdict(null, "gamesPlayed")[0]).toBe("draw");
    expect(verdict(YOU, "forfeit")).toEqual(["win", "Kim left or did not come back in time."]);
    expect(verdict(THEM, "forfeit")[1]).toMatch(/^You lost the connection/);
    expect(verdict(null, "aborted")).toEqual(["aborted", expect.stringMatching(/does not count/)]);
  });
});

describe("gameTitle", () => {
  it("names the game, so that nobody takes it for the whole series", () => {
    expect((["win", "loss", "draw", "aborted"] as const).map((o) => gameTitle(2, o))).toEqual([
      "Game 2 won!",
      "Game 2 lost",
      "Game 2: draw",
      "Game 2 stopped",
    ]);
  });
});

describe("gameRows", () => {
  it("says so if a result is not known, and never makes one up", () => {
    const result: MatchEndMessage = {
      matchId: "m2",
      series: null,
      winnerId: YOU,
      reason: "cleared",
      forfeit: null,
      endedAt: 0,
      standings: [],
      rating: null,
    };
    const rows = gameRows([{ gameNumber: 2, result, outcome: "win" }], series(1, 1, 2), YOU, "Kim");
    expect(rows).toEqual([
      { gameNumber: 1, outcome: null, verdict: "\u2013", detail: "It ended while you were away." },
      { gameNumber: 2, outcome: "win", verdict: "Won", detail: "You cleared the deal first." },
    ]);
  });
});

describe("resignWarning", () => {
  it("says what it means for the series", () => {
    expect(resignWarning(series(0, 0, 1), YOU)).toBe(
      "Your opponent wins game 1. The series goes on.",
    );
    expect(resignWarning(series(1, 0, 2), YOU)).toMatch(/goes on/);
    expect(resignWarning(series(0, 1, 2), YOU)).toBe("Your opponent wins game 2 and the series.");
    expect(resignWarning(series(0, 0, 3), YOU)).toMatch(/game 3 and the series/);
    expect(resignWarning(series(1, 0, 3), YOU)).toMatch(/ends in a draw/);
  });
});

describe("breakStatus", () => {
  const status = (more: Partial<Parameters<typeof breakStatus>[0]> = {}) =>
    breakStatus({
      nextGameAt: 10_000,
      now: 0,
      connection: "connected",
      restoring: false,
      opponentAway: false,
      opponentName: "Kim",
      ...more,
    });

  it("counts down, and never below 1", () => {
    expect(status()).toEqual({ text: "Next game in", seconds: 10 });
    expect(status({ now: 9_999 }).seconds).toBe(1);
    for (const now of [10_000, 25_000]) {
      expect(status({ now })).toEqual({
        text: "The next game starts in a moment.",
        seconds: null,
      });
    }
    expect(status({ nextGameAt: null }).seconds).toBeNull();
  });

  it("says who is disconnected instead", () => {
    expect(status({ opponentAway: true }).text).toMatch(/^Kim lost the connection/);
    expect(status({ connection: "reconnecting", opponentAway: true }).text).toMatch(/Reconnecting/);
    expect(status({ restoring: true }).seconds).toBeNull();
    expect(status({ connection: "closed" }).text).toMatch(/^Disconnected/);
  });
});
