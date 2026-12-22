import { TIERS } from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import { ratingChange, ratingChangeText, tierRange } from "./ratingChange.ts";

const change = (before: number | null, after: number | null, placementMatchesLeft = 0) => {
  const result = ratingChange({ before, after, placementMatchesLeft });
  if (result === null) throw new Error("No change");
  return result;
};
const text = (...args: Parameters<typeof change>) => ratingChangeText(change(...args));

/** Limits come from the shared file, so these tests survive a change to them. */
const [, silver, gold, platinum] = TIERS;

describe("ratingChange", () => {
  it("is nothing in an unrated match", () => {
    expect(ratingChange(null)).toBeNull();
  });

  it("counts placement matches and gives no tier until they are done", () => {
    expect(change(null, null, 3)).toEqual({ kind: "placement", played: 2, left: 3 });
    expect(text(null, null, 3).title).toBe("Placement 2 of 5");
    expect(text(null, null, 3).detail).toBe("3 more ranked matches to get your rank");
    expect(text(null, null, 1).detail).toBe("1 more ranked match to get your rank");
    expect(change(null, gold.minRating)).toMatchObject({ kind: "placed", tier: gold });
    expect(text(null, gold.minRating).title).toBe(`Your rank: ${gold.name}`);
  });

  it("tells going up, going down and staying apart", () => {
    const limit = platinum.minRating;
    expect(change(limit - 5, limit + 7)).toMatchObject({ kind: "up", tier: platinum });
    expect(change(limit + 5, limit - 7)).toMatchObject({ kind: "down", tier: gold });
    expect(change(limit + 5, limit + 17)).toMatchObject({ kind: "same", tier: platinum });
    expect(change(silver.minRating, limit)).toMatchObject({ kind: "up", tier: platinum });
  });

  it("goes by the whole numbers the player sees", () => {
    const limit = gold.minRating;
    expect(change(limit - 0.6, limit - 0.5)).toMatchObject({ kind: "up", after: limit });
    expect(change(limit - 0.4, limit + 0.4)).toMatchObject({ kind: "same", before: limit });
    expect(text(1500.4, 1512.6).detail).toBe("Rating 1500 \u2192 1513 (+13)");
  });

  it("puts the change into words", () => {
    expect(text(1500, 1488).detail).toBe("Rating 1500 \u2192 1488 (\u221212)");
    expect(text(1500, 1488).spokenDetail).toBe("Rating 1500 to 1488, down 12");
    expect(text(1500, 1500).detail).toBe("Rating 1500 \u2192 1500 (\u00B10)");
    expect(text(1500, 1500).spokenDetail).toBe("Rating 1500, no change");
  });
});

it("describes every tier's range without gaps", () => {
  const ranges = TIERS.map(tierRange);
  expect(ranges[0]).toBe(`below ${silver.minRating}`);
  expect(ranges[1]).toBe(`${silver.minRating} to ${gold.minRating - 1}`);
  expect(ranges.at(-1)).toBe(`${TIERS.at(-1)?.minRating} and above`);
});
