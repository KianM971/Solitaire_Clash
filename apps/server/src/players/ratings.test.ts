import { beforeEach, describe, expect, test } from "vitest";
import { updateRating } from "./glicko2.ts";
import {
  createMemoryRatingStore,
  NEW_PLAYER_RATING,
  type RatedMatchResult,
  type RatingStore,
  recordMatch,
  shownRating,
} from "./ratings.ts";

let store: RatingStore;
let nextMatch: number;

beforeEach(() => {
  store = createMemoryRatingStore();
  nextMatch = 1;
});

function finish(winnerId: string | null, overrides: Partial<RatedMatchResult> = {}) {
  return recordMatch(store, {
    matchId: `match-${nextMatch++}`,
    mode: "ranked",
    playerIds: ["ann", "ben"],
    winnerId,
    ...overrides,
  });
}

describe("recording a match", () => {
  test("rates both players from their ratings before the match", async () => {
    await finish("ann");
    const ann = await store.get("ann", "ranked");
    const ben = await store.get("ben", "ranked");
    expect(ann.rating).toBeGreaterThan(1500);
    expect(ben.rating).toBeLessThan(1500);

    const changes = await finish("ben");
    expect(changes).toEqual([
      {
        playerId: "ann",
        before: ann,
        after: { ...updateRating(ann, [{ opponent: ben, score: 0 }]), matchesPlayed: 2 },
      },
      {
        playerId: "ben",
        before: ben,
        after: { ...updateRating(ben, [{ opponent: ann, score: 1 }]), matchesPlayed: 2 },
      },
    ]);
    expect(await store.get("ann", "ranked")).toEqual(changes[0]?.after);
    expect(await store.get("ben", "ranked")).toEqual(changes[1]?.after);
  });

  test("a draw between new players keeps the rating but counts as played", async () => {
    await finish(null);
    expect(await store.get("ann", "ranked")).toMatchObject({ rating: 1500, matchesPlayed: 1 });
    expect(await store.get("ben", "ranked")).toMatchObject({ rating: 1500, matchesPlayed: 1 });
  });

  test("the same match counts once, also when reported twice at the same time", async () => {
    const [first, second] = await Promise.all([
      finish("ann", { matchId: "same" }),
      finish("ann", { matchId: "same" }),
    ]);
    const later = await finish("ben", { matchId: "same", playerIds: ["ben", "ann"] });
    expect(second).toEqual(first);
    expect(later).toEqual(first);
    expect(await store.get("ann", "ranked")).toEqual(first[0]?.after);
    expect((await store.get("ben", "ranked")).matchesPlayed).toBe(1);
  });

  test("matches that end at the same time are all counted", async () => {
    await Promise.all([finish("ann"), finish("ann", { playerIds: ["ann", "cem"] })]);
    expect((await store.get("ann", "ranked")).matchesPlayed).toBe(2);
  });

  test("saves nothing if rating the match fails, and it can be tried again", async () => {
    const failing = store.applyMatch("m", "ranked", ["ann", "ben"], () => {
      throw new Error("broken");
    });
    await expect(failing).rejects.toThrow("broken");
    expect(await store.get("ann", "ranked")).toEqual(NEW_PLAYER_RATING);

    await finish("ann", { matchId: "m" });
    expect((await store.get("ann", "ranked")).matchesPlayed).toBe(1);
  });

  test("ratings are separate for each mode", async () => {
    await finish("ann", { mode: "bestOf3" });
    expect((await store.get("ann", "bestOf3")).matchesPlayed).toBe(1);
    expect(await store.get("ann", "ranked")).toEqual(NEW_PLAYER_RATING);
  });

  test("refuses a match against yourself or a winner who did not play", async () => {
    await expect(finish("ann", { playerIds: ["ann", "ann"] })).rejects.toThrow("two different");
    await expect(finish("cem")).rejects.toThrow("did not play");
    expect(await store.get("ann", "ranked")).toEqual(NEW_PLAYER_RATING);
  });
});

describe("the shown rating", () => {
  test("is null until 5 placement matches are done, then a whole number", async () => {
    expect(shownRating(await store.get("ann", "ranked"))).toBeNull();
    for (let match = 1; match <= 4; match++) {
      await finish("ann");
      expect(shownRating(await store.get("ann", "ranked"))).toBeNull();
    }
    await finish("ann");
    const rating = await store.get("ann", "ranked");
    expect(shownRating(rating)).toBe(Math.round(rating.rating));
  });

  test("placement is separate for each mode", async () => {
    for (let match = 1; match <= 5; match++) await finish("ann");
    expect(shownRating(await store.get("ann", "ranked"))).not.toBeNull();
    expect(shownRating(await store.get("ann", "bestOf3"))).toBeNull();
  });
});
