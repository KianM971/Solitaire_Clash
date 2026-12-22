import { expect, it } from "vitest";
import { countdownText } from "./countdown.ts";

it("counts 3, 2, 1, Go! and is gone the rest of the time", () => {
  const at = (msBeforeStart: number) => countdownText(10_000 - msBeforeStart, 10_000);
  expect([3050, 3000, 2001, 2000, 1001, 1000, 1, 0, -699, -700].map(at)).toEqual([
    null,
    "3",
    "3",
    "2",
    "2",
    "1",
    "1",
    "Go!",
    "Go!",
    null,
  ]);
});
