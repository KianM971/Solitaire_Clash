import { MATCH_FORMATS, type MatchFormat } from "@solitaire-clash/shared";
import { expect, test } from "vitest";
import { createDevEconomy } from "./dev-services.ts";
import { type FinishedMatch, findRewards } from "./rewards.ts";

const FORMATS = Object.keys(MATCH_FORMATS) as MatchFormat[];
const MIN_MOVES = 10;

/** Anna won, and both made enough moves. */
function finished(changes: Partial<FinishedMatch> = {}): FinishedMatch {
  return {
    matchId: "match",
    mode: "friend",
    format: "single",
    result: { winnerId: "anna", reason: "wins" },
    forfeitedBy: null,
    players: withMoves(50, 50),
    ...changes,
  };
}

function withMoves(anna: number, ben: number): FinishedMatch["players"] {
  return [
    { playerId: "anna", keptMoves: anna },
    { playerId: "ben", keptMoves: ben },
  ];
}

/** Who gets what, such as { anna: "friend.single.win" }. */
function rewards(changes: Partial<FinishedMatch>): Record<string, string> {
  const requests = findRewards(finished(changes), MIN_MOVES);
  return Object.fromEntries(requests.map(({ playerId, rewardId }) => [playerId, rewardId]));
}

test("a reward belongs to its match", () => {
  expect(findRewards(finished(), MIN_MOVES)).toEqual([
    { playerId: "anna", reason: "matchPlayed", rewardId: "friend.single.win", matchId: "match" },
    { playerId: "ben", reason: "matchPlayed", rewardId: "friend.single.loss", matchId: "match" },
  ]);
});

test.each(FORMATS)("%s: a win, a loss and a draw have rewards of their own", (format) => {
  expect(rewards({ format })).toEqual({
    anna: `friend.${format}.win`,
    ben: `friend.${format}.loss`,
  });
  expect(rewards({ format, result: { winnerId: null, reason: "gamesPlayed" } })).toEqual({
    anna: `friend.${format}.draw`,
    ben: `friend.${format}.draw`,
  });
});

test("whoever forfeits gets nothing, no matter how much they played", () => {
  const result = { winnerId: "anna", reason: "forfeit" } as const;
  expect(rewards({ result, forfeitedBy: "ben" })).toEqual({ anna: "friend.single.win" });
});

test("only a winner needs no number of moves", () => {
  expect(rewards({ players: withMoves(0, 9) })).toEqual({ anna: "friend.single.win" });
  expect(rewards({ players: withMoves(0, 10) })).toHaveProperty("ben", "friend.single.loss");
  const result = { winnerId: null, reason: "gamesPlayed" } as const;
  expect(rewards({ result, players: withMoves(9, 10) })).toEqual({ ben: "friend.single.draw" });
  expect(rewards({ result, players: withMoves(0, 0) })).toEqual({});
});

test("an aborted match pays nobody", () => {
  expect(rewards({ result: { winnerId: null, reason: "aborted" } })).toEqual({});
});

test.each(FORMATS)(
  "%s: all rewards exist, and a match reported twice pays once",
  async (format) => {
    const economy = createDevEconomy();
    const won = finished({ format });
    const drawn = finished({
      format,
      matchId: "drawn",
      result: { winnerId: null, reason: "gamesPlayed" },
    });
    for (const match of [won, drawn]) {
      for (const isNew of [true, false]) {
        for (const request of findRewards(match, MIN_MOVES)) {
          expect((await economy.grantReward(request)).isNew).toBe(isNew);
        }
      }
    }
    const placeholders = { single: [75, 35], timeLimit: [30, 15], bestOf3: [180, 90] }[format];
    expect((await economy.getAccount("anna")).balances.coins).toBe(placeholders[0]);
    expect((await economy.getAccount("ben")).balances.coins).toBe(placeholders[1]);
  },
);
