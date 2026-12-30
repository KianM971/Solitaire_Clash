import { describe, expect, it } from "vitest";
import { resultInWords, resultValue } from "./resultText.ts";

describe("the result of a 2-minute game in words", () => {
  it("is the time of a cleared deal, with tenths", () => {
    expect(resultValue({ cleared: true, timeMs: 103_290 })).toBe("1:43.2");
    expect(resultInWords({ cleared: true, timeMs: 103_290 })).toBe("cleared in 1:43.2");
  });

  it("is the cards on the foundations otherwise", () => {
    expect(resultValue({ cleared: false, cards: 14 })).toBe("14 / 52");
    expect(resultInWords({ cleared: false, cards: 1 })).toBe("1 of 52 cards");
  });
});
