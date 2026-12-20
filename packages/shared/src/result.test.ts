import { expect, test } from "vitest";
import { compareAtTimeout } from "./result.ts";

const standing = (foundationCount: number, foundationCountSince: number) => ({
  foundationCount,
  foundationCountSince,
});

test.each([
  ["more cards win, even if reached later", standing(21, 900), standing(20, 100), -1],
  ["with equal cards, reaching them first wins", standing(20, 190), standing(20, 245), -1],
  ["equal cards at the same moment is a draw", standing(20, 190), standing(20, 190), 0],
  ["nobody with a card is a draw, whatever the times", standing(0, 50), standing(0, 10), 0],
])("%s", (_, a, b, expected) => {
  expect(Math.sign(compareAtTimeout(a, b))).toBe(expected);
  expect(Math.sign(compareAtTimeout(b, a)) + expected).toBe(0);
});
