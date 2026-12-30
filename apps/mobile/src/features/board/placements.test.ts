import { createDeal, createGame, toVisibleState } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { position, testSeed } from "../../test/positions";
import { computeLayout } from "./layout";
import { computePlacements, touchAt } from "./placements";

const layout = computeLayout(390, 700);

describe("computePlacements", () => {
  test("a fresh deal: 28 tableau cards, 7 face up, and a short stock pile", () => {
    const view = toVisibleState(createGame(createDeal(testSeed(5))));
    const placements = computePlacements(view, layout);
    const tableau = placements.filter((p) => p.tableau !== null);
    expect(tableau).toHaveLength(28);
    expect(tableau.filter((p) => p.card !== null)).toHaveLength(7);
    expect(placements.filter((p) => p.key.startsWith("stock-"))).toHaveLength(3);
    expect(new Set(placements.map((p) => p.key)).size).toBe(placements.length);
  });

  test("face-down cards carry no identity and cannot be touched", () => {
    const view = toVisibleState(createGame(createDeal(testSeed(5))));
    for (const p of computePlacements(view, layout).filter((p) => p.card === null)) {
      expect(p.source).toBeNull();
      expect(p.key).toMatch(/^(stock-\d|down-\d-\d)$/);
    }
  });

  test("a face-up card drags every card above it along", () => {
    const view = toVisibleState(position({ columns: ["1C|13S 12H 11S"] }));
    const placements = computePlacements(view, layout);
    const king = placements.find((p) => p.key === "s13");
    expect(king?.source).toEqual({ pile: "tableau", column: 0, index: 0 });
    expect(king?.group).toBe("s13,h12,s11");
    expect(placements.find((p) => p.key === "s11")?.group).toBe("s11");
    const ys = ["down-0-0", "s13", "h12", "s11"].map(
      (key) => placements.find((p) => p.key === key)?.y,
    );
    expect(ys).toEqual([...ys].sort((a, b) => (a ?? 0) - (b ?? 0)));
  });

  test("only the top waste card is playable and only the top three are drawn", () => {
    const view = toVisibleState(position({ waste: "1C 2C 3C 4C 5C" }));
    const waste = computePlacements(view, layout).filter((p) => p.y === layout.topRowY && p.card);
    expect(waste.map((p) => p.key)).toEqual(["c3", "c4", "c5"]);
    expect(waste.map((p) => p.source)).toEqual([null, null, { pile: "waste" }]);
    expect(new Set(waste.map((p) => p.x))).toEqual(new Set([layout.wasteX]));
  });

  test("fans the waste when the settings draw more than one card", () => {
    const view = toVisibleState(position({ waste: "1C 2C 3C", drawCount: 3 }));
    const xs = computePlacements(view, layout)
      .filter((p) => p.card !== null)
      .map((p) => p.x);
    expect(xs).toEqual([
      layout.wasteX - 2 * layout.wasteFan,
      layout.wasteX - layout.wasteFan,
      layout.wasteX,
    ]);
  });

  test("foundations show their top three cards, or all of them for the win", () => {
    const view = toVisibleState(position({ foundations: { hearts: 5 } }));
    expect(computePlacements(view, layout).map((p) => p.key)).toEqual(["h3", "h4", "h5"]);
    expect(computePlacements(view, layout, { allFoundationCards: true })).toHaveLength(5);
    const top = computePlacements(view, layout).find((p) => p.key === "h5");
    expect(top?.source).toEqual({ pile: "foundation", suit: "hearts" });
    expect(top?.x).toBe(layout.foundationX.hearts);
    expect(top?.home).toBe(true);
    expect(computePlacements(view, layout).find((p) => p.key === "h4")?.source).toBeNull();
  });
});

describe("touchAt", () => {
  const state = position({
    stock: "2D",
    waste: "3D 4D",
    columns: ["1C|13S 12H", "5C 6C|9H"],
    foundations: { clubs: 0, hearts: 2 },
  });
  const placements = computePlacements(toVisibleState(state), layout);
  const middle = layout.cardWidth / 2;
  const at = (x: number, y: number) => touchAt(placements, layout, x + middle, y + 2);
  const placeOf = (key: string) => {
    const placement = placements.find((p) => p.key === key);
    if (placement === undefined) throw new Error(key);
    return at(placement.x, placement.y);
  };

  test("finds the topmost card at a point", () => {
    expect(placeOf("s13")).toEqual({ pile: "tableau", column: 0, index: 0 });
    expect(placeOf("h12")).toEqual({ pile: "tableau", column: 0, index: 1 });
    expect(placeOf("d4")).toEqual({ pile: "waste" });
    expect(placeOf("h2")).toEqual({ pile: "foundation", suit: "hearts" });
  });

  test("finds the stock", () => {
    expect(at(layout.stockX, layout.topRowY)).toBe("stock");
  });

  test("finds nothing on a face-down card, an empty pile or the table", () => {
    expect(placeOf("down-1-0")).toBeNull();
    expect(at(layout.foundationX.clubs, layout.topRowY)).toBeNull();
    expect(at(0, layout.height - 10)).toBeNull();
  });
});
