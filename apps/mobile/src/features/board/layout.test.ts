import { SUITS } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { columnSpacing, computeLayout, overlapArea, tableauCardY } from "./layout";

describe("computeLayout", () => {
  const layout = computeLayout(390, 700);

  test("fits seven columns side by side on a phone", () => {
    const last = layout.columnX[6] ?? 0;
    expect(layout.columnX).toHaveLength(7);
    expect(layout.columnX[0]).toBeGreaterThanOrEqual(0);
    expect(last + layout.cardWidth).toBeLessThanOrEqual(390);
    for (let i = 1; i < 7; i++) {
      expect((layout.columnX[i] ?? 0) - (layout.columnX[i - 1] ?? 0)).toBeGreaterThan(
        layout.cardWidth,
      );
    }
    expect(layout.cardWidth).toBeGreaterThan(48);
  });

  test("puts the stock at the far right for the thumb, foundations at the left", () => {
    expect(layout.stockX).toBe(layout.columnX[6]);
    expect(layout.wasteX).toBe(layout.columnX[5]);
    expect(SUITS.map((suit) => layout.foundationX[suit])).toEqual(layout.columnX.slice(0, 4));
    expect(layout.tableauY).toBeGreaterThan(layout.topRowY + layout.cardHeight);
  });

  test("limits the card size by height on wide screens", () => {
    const tablet = computeLayout(1024, 700);
    expect(tablet.cardHeight).toBeLessThanOrEqual(700 / 6 + 1);
    expect(tablet.columnX[0]).toBeGreaterThan(100);
  });
});

describe("columnSpacing", () => {
  test("uses the normal spacing when the column fits", () => {
    const layout = computeLayout(390, 700);
    expect(columnSpacing(layout, 3, 2)).toEqual({
      faceDown: layout.faceDownOffset,
      faceUp: layout.faceUpOffset,
    });
  });

  test("squeezes a tall column so its top card stays on the board", () => {
    const layout = computeLayout(390, 520);
    const topY = tableauCardY(layout, 6, 13, 18);
    expect(topY + layout.cardHeight).toBeLessThanOrEqual(layout.tableauBottom + 0.001);
    const spacing = columnSpacing(layout, 6, 13);
    expect(spacing.faceUp).toBeGreaterThan(spacing.faceDown);
  });
});

describe("tableauCardY", () => {
  test("steps by the face-down spacing first, then the face-up spacing", () => {
    const layout = computeLayout(390, 700);
    expect(tableauCardY(layout, 2, 2, 0)).toBe(layout.tableauY);
    expect(tableauCardY(layout, 2, 2, 2)).toBe(layout.tableauY + 2 * layout.faceDownOffset);
    expect(tableauCardY(layout, 2, 2, 3)).toBe(
      layout.tableauY + 2 * layout.faceDownOffset + layout.faceUpOffset,
    );
  });
});

describe("overlapArea", () => {
  test("is the shared area, or 0 when apart", () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(overlapArea(a, { x: 5, y: 5, width: 10, height: 10 })).toBe(25);
    expect(overlapArea(a, { x: 10, y: 0, width: 10, height: 10 })).toBe(0);
  });
});
