import { describe, expect, test } from "vitest";
import { feedbackForMove } from "./feedback";

describe("feedbackForMove", () => {
  test("a win beats everything", () => {
    expect(feedbackForMove({ type: "tableauToFoundation", from: 0 }, 0, true).haptic).toBe("win");
  });

  test("foundation moves sound different from tableau moves", () => {
    expect(feedbackForMove({ type: "wasteToFoundation" }, 0, false).sounds).toEqual(["foundation"]);
    expect(feedbackForMove({ type: "wasteToTableau", to: 2 }, 0, false).sounds).toEqual(["drop"]);
  });

  test("adds the flip sound when a card turns over", () => {
    const move = { type: "tableauToTableau", from: 0, to: 1, count: 1 } as const;
    expect(feedbackForMove(move, 1, false).sounds).toEqual(["drop", "flip"]);
  });

  test("drawing is a light tick", () => {
    expect(feedbackForMove({ type: "draw" }, 1, false)).toEqual({
      sounds: ["flip"],
      haptic: "draw",
    });
  });
});
