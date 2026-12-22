import { expect, test } from "vitest";
import { TIERS, tierFor } from "./index.ts";

test.each([
  [1200, "Bronze", "Silver"],
  [1400, "Silver", "Gold"],
  [1600, "Gold", "Platinum"],
  [1800, "Platinum", "Diamond"],
  [2000, "Diamond", "Master"],
  [2200, "Master", "Grandmaster"],
])("a new tier starts at %i", (limit, below, above) => {
  expect(tierFor(limit - 1).name).toBe(below);
  expect(tierFor(limit).name).toBe(above);
  expect(tierFor(limit + 1).name).toBe(above);
});

test("a rating is rounded like on the screen", () => {
  expect(tierFor(1199.4).name).toBe("Bronze");
  expect(tierFor(1199.6).name).toBe("Silver");
});

test("the first and last tier are open-ended, and a new player starts in Gold", () => {
  expect(tierFor(-50).name).toBe("Bronze");
  expect(tierFor(9000).name).toBe("Grandmaster");
  expect(tierFor(1500).name).toBe("Gold");
});

test("ids are unique", () => {
  expect(new Set(TIERS.map(({ id }) => id)).size).toBe(TIERS.length);
});
