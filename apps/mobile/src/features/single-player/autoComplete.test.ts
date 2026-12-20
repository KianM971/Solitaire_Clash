import { applyMove, isCleared, toVisibleState } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { position } from "../../test/positions";
import { mayAutoComplete, nextAutoCompleteMove, planAutoComplete } from "./autoComplete";

const DONE_EXCEPT_HIGH_BLACK = { hearts: 13, diamonds: 13, spades: 10, clubs: 10 } as const;

describe("mayAutoComplete", () => {
  test("only once no tableau card is face down", () => {
    const hidden = position({ columns: ["1H|13S"] });
    const open = position({ columns: ["|13S 12H"], stock: "1H" });
    expect(mayAutoComplete(toVisibleState(hidden))).toBe(false);
    expect(mayAutoComplete(toVisibleState(open))).toBe(true);
  });

  test("not when the deal is already cleared", () => {
    const cleared = position({ foundations: { hearts: 13, diamonds: 13, spades: 13, clubs: 13 } });
    expect(mayAutoComplete(toVisibleState(cleared))).toBe(false);
  });
});

describe("nextAutoCompleteMove", () => {
  test("prefers a foundation move over drawing", () => {
    const state = position({
      foundations: DONE_EXCEPT_HIGH_BLACK,
      columns: ["|11S"],
      stock: "12S",
    });
    expect(nextAutoCompleteMove(state)).toEqual({ type: "tableauToFoundation", from: 0 });
  });

  test("draws, then recycles, when nothing fits", () => {
    const drawing = position({
      foundations: DONE_EXCEPT_HIGH_BLACK,
      columns: ["|13S"],
      stock: "11S",
    });
    expect(nextAutoCompleteMove(drawing)).toEqual({ type: "draw" });
    const recycling = position({
      foundations: DONE_EXCEPT_HIGH_BLACK,
      columns: ["|13S"],
      waste: "11S 12C",
    });
    expect(nextAutoCompleteMove(recycling)).toEqual({ type: "recycle" });
  });

  test("works on the visible state alone", () => {
    const state = position({ foundations: DONE_EXCEPT_HIGH_BLACK, columns: ["|11S"] });
    expect(nextAutoCompleteMove(toVisibleState(state))).toEqual({
      type: "tableauToFoundation",
      from: 0,
    });
  });
});

describe("planAutoComplete", () => {
  test("clears a deal with cards left in stock and waste", () => {
    const start = position({
      foundations: DONE_EXCEPT_HIGH_BLACK,
      columns: ["|13C", "|13S"],
      stock: "11S 12C",
      waste: "11C 12S",
    });
    const plan = planAutoComplete(start);
    expect(plan).not.toBeNull();
    let state = start;
    for (const move of plan ?? []) {
      const result = applyMove(state, move);
      if (!result.ok) throw new Error(result.reason);
      state = result.state;
    }
    expect(isCleared(state)).toBe(true);
  });

  test("gives up when Draw-3 never brings the needed card to the top", () => {
    // Draw-3 shows stock cards 10, 7, 4, 1 and 0 (counted from the bottom); the ace sits at 12.
    const stuck = position({
      drawCount: 3,
      foundations: { hearts: 13, diamonds: 13, spades: 13, clubs: 0 },
      stock: "13C 12C 11C 10C 9C 8C 7C 6C 5C 4C 3C 2C 1C",
    });
    expect(mayAutoComplete(toVisibleState(stuck))).toBe(true);
    expect(planAutoComplete(stuck)).toBeNull();
  });

  test("returns an empty plan for a cleared deal", () => {
    const cleared = position({ foundations: { hearts: 13, diamonds: 13, spades: 13, clubs: 13 } });
    expect(planAutoComplete(cleared)).toEqual([]);
  });
});
