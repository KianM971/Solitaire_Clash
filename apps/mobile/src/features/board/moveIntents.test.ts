import { toVisibleState } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { position } from "../../test/positions";
import { computeLayout, tableauCardY } from "./layout";
import { dropMove, dropTargetsAt, moveBetween, stockTapMove, tapMove } from "./moveIntents";

const layout = computeLayout(390, 700);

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
