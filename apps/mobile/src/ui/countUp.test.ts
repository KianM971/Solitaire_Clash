import { expect, it } from "vitest";
import { COUNT_UP_MS, countUp } from "./countUp.ts";

it("starts at the old number, ends exactly at the new one and never goes back", () => {
  for (const [from, to] of [
    [0, 150],
    [687, 187],
  ] as const) {
    const shown = Array.from({ length: 21 }, (_, step) => countUp(from, to, step * 30));
    expect(shown[0]).toBe(from);
    expect(shown.at(-1)).toBe(to);
    const direction = Math.sign(to - from);
    expect(shown.every((n, i) => i === 0 || (n - (shown[i - 1] ?? n)) * direction >= 0)).toBe(true);
  }
});

it("stays inside the range when the clock jumps", () => {
  expect(countUp(10, 20, -500)).toBe(10);
  expect(countUp(10, 20, COUNT_UP_MS * 50)).toBe(20);
});
