import { type Move, predictMove, toVisibleState } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { position } from "../../test/positions";
import { computeLayout, tableauCardY } from "./layout";
import {
  dropMoves,
  dropTargetsAt,
  isDoubleTap,
  moveBetween,
  stockTapMoves,
  tapMoves,
} from "./moveIntents";

const layout = computeLayout(390, 700);

/** Without pending cards a touch means one move or none. */
const only = (moves: readonly Move[]) => {
  expect(moves.length).toBeLessThan(2);
  return moves[0] ?? null;
};
const tapMove = (...args: Parameters<typeof tapMoves>) => only(tapMoves(...args));
const dropMove = (...args: Parameters<typeof dropMoves>) => only(dropMoves(...args));
const stockTapMove = (...args: Parameters<typeof stockTapMoves>) => only(stockTapMoves(...args));

describe("moveBetween", () => {
  const view = toVisibleState(position({ columns: ["|13S 12H 11S"] }));

  test("names the move for each source and target", () => {
    expect(moveBetween(view, { pile: "waste" }, { pile: "foundation" })).toEqual({
      type: "wasteToFoundation",
    });
    expect(
      moveBetween(view, { pile: "tableau", column: 0, index: 1 }, { pile: "tableau", column: 3 }),
    ).toEqual({
      type: "tableauToTableau",
      from: 0,
      to: 3,
      count: 2,
    });
    expect(
      moveBetween(view, { pile: "foundation", suit: "hearts" }, { pile: "tableau", column: 2 }),
    ).toEqual({
      type: "foundationToTableau",
      suit: "hearts",
      to: 2,
    });
  });

  test("has no move for impossible combinations", () => {
    const stack = { pile: "tableau", column: 0, index: 0 } as const;
    expect(moveBetween(view, stack, { pile: "foundation" })).toBeNull();
    expect(moveBetween(view, stack, { pile: "tableau", column: 0 })).toBeNull();
    expect(
      moveBetween(view, { pile: "foundation", suit: "hearts" }, { pile: "foundation" }),
    ).toBeNull();
  });
});

describe("tapMove", () => {
  test("sends a card to its foundation first", () => {
    const view = toVisibleState(position({ waste: "1H", columns: ["|2S"] }));
    expect(tapMove(view, { pile: "waste" })).toEqual({ type: "wasteToFoundation" });
  });

  test("otherwise onto the nearest fitting column to the right, wrapping around", () => {
    const view = toVisibleState(position({ columns: ["", "|7S", "", "|6H", "", "|7C"] }));
    expect(tapMove(view, { pile: "tableau", column: 3, index: 0 })).toEqual({
      type: "tableauToTableau",
      from: 3,
      to: 5,
      count: 1,
    });
  });

  test("prefers a column with cards over an empty one", () => {
    const view = toVisibleState(position({ columns: ["|12H", "", "|13S", "1C|13C"] }));
    expect(tapMove(view, { pile: "tableau", column: 0, index: 0 })).toEqual({
      type: "tableauToTableau",
      from: 0,
      to: 2,
      count: 1,
    });
  });

  test("moves a king off face-down cards into an empty column, but not a lone king", () => {
    const view = toVisibleState(position({ columns: ["1C|13S", "|13H"] }));
    expect(tapMove(view, { pile: "tableau", column: 0, index: 0 })).toEqual({
      type: "tableauToTableau",
      from: 0,
      to: 2,
      count: 1,
    });
    expect(tapMove(view, { pile: "tableau", column: 1, index: 0 })).toBeNull();
  });

  test("can take a card back from a foundation", () => {
    const view = toVisibleState(position({ foundations: { hearts: 6 }, columns: ["|7S"] }));
    expect(tapMove(view, { pile: "foundation", suit: "hearts" })).toEqual({
      type: "foundationToTableau",
      suit: "hearts",
      to: 0,
    });
  });

  test("returns null when the card fits nowhere", () => {
    const view = toVisibleState(position({ waste: "5H", columns: ["|9S"] }));
    expect(tapMove(view, { pile: "waste" })).toBeNull();
  });
});

describe("tapMove from a foundation", () => {
  const tapHearts = (foundation: number, columns: string[]) =>
    tapMove(toVisibleState(position({ foundations: { hearts: foundation }, columns })), {
      pile: "foundation",
      suit: "hearts",
    });
  const heartsTo = (to: number) => ({ type: "foundationToTableau", suit: "hearts", to });

  test("takes the leftmost column if two fit", () => {
    expect(tapHearts(6, ["|9D", "", "|7S", "", "|7C"])).toEqual(heartsTo(2));
  });

  test("does nothing if no column fits, even with an empty one", () => {
    expect(tapHearts(6, ["|7D", "|8S", ""])).toBeNull();
  });

  test("sends a king to the leftmost empty column, or nowhere", () => {
    expect(tapHearts(13, ["|9S", "", ""])).toEqual(heartsTo(1));
    expect(tapHearts(13, ["|9S", "|9C", "|8S", "|8C", "|7S", "|7C", "|6S"])).toBeNull();
  });

  test("moves an ace only onto a black two, as the engine allows", () => {
    expect(tapHearts(1, ["|3S", "", "|2D"])).toBeNull();
    expect(tapHearts(1, ["|3S", "|2S"])).toEqual(heartsTo(1));
  });

  test("does nothing on an empty foundation", () => {
    expect(tapHearts(0, ["|2S", ""])).toBeNull();
  });
});

describe("isDoubleTap", () => {
  test("a second tap counts as a double tap only shortly after a tap moved the card", () => {
    expect(isDoubleTap(null, 1_000)).toBe(false);
    expect(isDoubleTap(1_000, 1_150)).toBe(true);
    expect(isDoubleTap(1_000, 1_349)).toBe(true);
    expect(isDoubleTap(1_000, 1_350)).toBe(false);
  });
});

describe("stockTapMove", () => {
  test("draws, recycles when the stock is empty, or does nothing", () => {
    expect(stockTapMove(toVisibleState(position({ stock: "1C" })))).toEqual({ type: "draw" });
    expect(stockTapMove(toVisibleState(position({ waste: "1C" })))).toEqual({ type: "recycle" });
    expect(stockTapMove(toVisibleState(position({})))).toBeNull();
  });
});

describe("dropTargetsAt and dropMove", () => {
  const view = toVisibleState(position({ waste: "6H", columns: ["|9S", "2C|7S", "|7C"] }));
  const cardAt = (x: number, y: number) => ({
    x,
    y,
    width: layout.cardWidth,
    height: layout.cardHeight,
  });

  test("ranks the targets by how much the dragged card covers them", () => {
    const columnTop = tableauCardY(layout, 1, 1, 1);
    const x = (layout.columnX[1] ?? 0) + layout.cardWidth * 0.3;
    const targets = dropTargetsAt(layout, view, cardAt(x, columnTop + 10));
    expect(targets[0]).toEqual({ pile: "tableau", column: 1 });
    expect(targets[1]).toEqual({ pile: "tableau", column: 2 });
  });

  test("any foundation slot is a foundation target", () => {
    const targets = dropTargetsAt(layout, view, cardAt(layout.foundationX.spades, layout.topRowY));
    expect(targets).toEqual([{ pile: "foundation" }]);
  });

  test("dropMove takes the best target that is legal", () => {
    const targets = [
      { pile: "tableau", column: 0 },
      { pile: "tableau", column: 2 },
    ] as const;
    expect(dropMove(view, { pile: "waste" }, targets)).toEqual({ type: "wasteToTableau", to: 2 });
    expect(dropMove(view, { pile: "waste" }, [{ pile: "foundation" }])).toBeNull();
  });
});

describe("with a pending card", () => {
  const drawn = predictMove(
    toVisibleState(position({ stock: "5H", columns: ["|6S", "", "|7D"] })),
    { type: "draw" },
  );

  test("a tap on it means every move it could turn out to make, cards before empty columns", () => {
    const moves = tapMoves(drawn, { pile: "waste" });
    expect(moves.slice(0, 4)).toEqual([
      { type: "wasteToFoundation" },
      { type: "wasteToTableau", to: 0 },
      { type: "wasteToTableau", to: 2 },
      { type: "wasteToTableau", to: 1 },
    ]);
  });

  test("a drop of it means only the targets under it", () => {
    const targets = [{ pile: "tableau", column: 2 }] as const;
    expect(dropMoves(drawn, { pile: "waste" }, targets)).toEqual([
      { type: "wasteToTableau", to: 2 },
    ]);
  });

  test("cards we know still move at once", () => {
    expect(tapMoves(drawn, { pile: "tableau", column: 0, index: 0 })).toEqual([
      { type: "tableauToTableau", from: 0, to: 2, count: 1 },
    ]);
  });
});
