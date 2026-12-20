import type { JoinQueueMessage } from "@solitaire-clash/shared";
import { beforeEach, describe, expect, test } from "vitest";
import { createMatchmaker, type Matchmaker, parseJoinQueue } from "./matchmaking.ts";

let time: number;
let matchmaker: Matchmaker;

beforeEach(() => {
  time = 1_000_000;
  matchmaker = createMatchmaker({
    range: { initial: 100, growthPerSecond: 10 },
    now: () => time,
  });
});

const RANKED: JoinQueueMessage = { mode: "ranked" };

function join(playerId: string, rating = 1500, queue = RANKED, sessionId = `${playerId}-1`) {
  matchmaker.join({ playerId, sessionId, rating }, queue);
}

const findPairs = () =>
  matchmaker.findMatches().map(({ players }) => players.map(({ playerId }) => playerId));

describe("pairing", () => {
  test("pairs two players with similar ratings once and returns who they are", () => {
    join("ann", 1500);
    join("ben", 1600);
    expect(matchmaker.findMatches()).toEqual([
      {
        queue: RANKED,
        players: [
          { playerId: "ann", sessionId: "ann-1", rating: 1500 },
          { playerId: "ben", sessionId: "ben-1", rating: 1600 },
        ],
      },
    ]);
    expect(findPairs()).toEqual([]);
  });

  test("one player alone gets no match", () => {
    join("ann");
    time += 3_600_000;
    expect(findPairs()).toEqual([]);
  });

  test("picks the closest rating, starting with whoever waited longest", () => {
    join("ann", 1500);
    join("ben", 1580);
    join("cem", 1510);
    join("dia", 1590);
    expect(findPairs()).toEqual([
      ["ann", "cem"],
      ["ben", "dia"],
    ]);
  });

  test("with equal ratings, the longest waiting opponent goes first", () => {
    join("ann");
    join("ben");
    join("cem");
    expect(findPairs()).toEqual([["ann", "ben"]]);
    join("dia");
    expect(findPairs()).toEqual([["cem", "dia"]]);
  });
});

describe("widening the range", () => {
  test("a larger gap is accepted after waiting", () => {
    join("ann", 1500);
    join("ben", 1700);
    expect(findPairs()).toEqual([]);
    time += 9_999;
    expect(findPairs()).toEqual([]);
    time += 1;
    expect(findPairs()).toEqual([["ann", "ben"]]);
  });

  test("the gap must be fine for both, so a new player is not pulled into an unfair match", () => {
    join("ann", 1500);
    time += 60_000;
    join("ben", 1700);
    expect(findPairs()).toEqual([]);
    time += 10_000;
    expect(findPairs()).toEqual([["ann", "ben"]]);
  });
});

describe("separate queues", () => {
  test("players in different modes are never paired", () => {
    join("ann", 1500, { mode: "ranked" });
    join("ben", 1500, { mode: "bestOf3" });
    join("cem", 1500, { mode: "casual" });
    join("dia", 1500, { mode: "arcade", tableId: null });
    time += 3_600_000;
    expect(findPairs()).toEqual([]);
  });

  test("arcade players are only paired at the same table", () => {
    join("ann", 1500, { mode: "arcade", tableId: "vienna" });
    join("ben", 1500, { mode: "arcade", tableId: "new-york" });
    join("cem", 1500, { mode: "arcade", tableId: null });
    join("dia", 1500, { mode: "arcade", tableId: "null" });
    time += 3_600_000;
    expect(findPairs()).toEqual([]);

    join("eli", 1500, { mode: "arcade", tableId: "new-york" });
    join("fay", 1500, { mode: "arcade", tableId: null });
    expect(findPairs()).toEqual([
      ["ben", "eli"],
      ["cem", "fay"],
    ]);
  });
});

describe("joining twice", () => {
  test("never pairs a player with themselves", () => {
    join("ann", 1500, RANKED, "phone");
    join("ann", 1500, RANKED, "tablet");
    expect(findPairs()).toEqual([]);
  });

  test("the same queue again keeps the waiting time and uses the new connection", () => {
    join("ann", 1500, RANKED, "old");
    join("ben", 1700);
    time += 5_000;
    join("ann", 1500, RANKED, "new");
    time += 5_000;
    const [match] = matchmaker.findMatches();
    expect(match?.players.map(({ sessionId }) => sessionId)).toEqual(["new", "ben-1"]);
  });

  test("the same queue again does not lose the place in line", () => {
    join("ann");
    join("ben");
    join("ann");
    join("cem");
    expect(findPairs()).toEqual([["ann", "ben"]]);
  });

  test("another queue replaces the first and starts waiting again", () => {
    join("ann", 1500, { mode: "casual" });
    join("ben", 1500, { mode: "casual" });
    time += 60_000;
    join("ann", 1500, RANKED);
    join("cem", 1700, RANKED);
    expect(findPairs()).toEqual([]);
    time += 10_000;
    expect(findPairs()).toEqual([["ann", "cem"]]);
  });
});

describe("leaving and disconnecting", () => {
  test("a player who left is not paired, and joining again starts from zero", () => {
    join("ann", 1500);
    join("ben", 1700);
    time += 60_000;
    matchmaker.leave("ann", "ann-1");
    expect(findPairs()).toEqual([]);
    join("ann", 1500);
    expect(findPairs()).toEqual([]);
  });

  test("an old connection closing late does not remove the new one", () => {
    join("ann", 1500, RANKED, "old");
    join("ann", 1500, RANKED, "new");
    matchmaker.leave("ann", "old");
    join("ben");
    expect(findPairs()).toEqual([["ann", "ben"]]);
  });

  test("leaving without waiting does nothing", () => {
    expect(() => matchmaker.leave("ann", "ann-1")).not.toThrow();
  });
});

describe("parseJoinQueue", () => {
  test.each([
    { mode: "ranked" },
    { mode: "bestOf3" },
    { mode: "casual" },
    { mode: "arcade", tableId: "vienna" },
    { mode: "arcade", tableId: null },
  ])("accepts %j", (message) => {
    expect(parseJoinQueue(message)).toEqual(message);
  });

  test.each([
    undefined,
    null,
    "ranked",
    {},
    { mode: "royale" },
    { mode: "friend" },
    { mode: "arcade" },
    { mode: "arcade", tableId: 1 },
  ])("refuses %j", (message) => {
    expect(parseJoinQueue(message)).toBeNull();
  });

  test("drops fields that do not belong", () => {
    expect(parseJoinQueue({ mode: "ranked", tableId: "vienna" })).toEqual({ mode: "ranked" });
  });
});
