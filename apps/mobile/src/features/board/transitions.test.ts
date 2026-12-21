import {
  applyMove,
  createDeal,
  createGame,
  fillRevealed,
  type GameState,
  type Move,
  predictMove,
  toVisibleState,
} from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { card, position, testSeed } from "../../test/positions";
import { cardId } from "./cardFace";
import { computeLayout } from "./layout";
import { computePlacements } from "./placements";
import {
  celebrationOrder,
  computeEntrances,
  computeExits,
  DEAL_STEP_MS,
  dealOrder,
} from "./transitions";

const layout = computeLayout(390, 700);

function play(state: GameState, move: Move): GameState {
  const result = applyMove(state, move);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
}

function entrances(before: GameState | null, after: GameState) {
  const to = toVisibleState(after);
  const from = before === null ? null : toVisibleState(before);
  return computeEntrances(from, to, computePlacements(to, layout), layout);
}

function exits(before: GameState, after: GameState) {
  const from = toVisibleState(before);
  return computeExits(from, toVisibleState(after), computePlacements(from, layout), layout);
}

describe("dealOrder", () => {
  test("deals row by row, left to right", () => {
    expect(dealOrder(0, 0)).toBe(0);
    expect(dealOrder(6, 0)).toBe(6);
    expect(dealOrder(1, 1)).toBe(7);
    expect(dealOrder(6, 6)).toBe(27);
  });
});

describe("computeEntrances", () => {
  test("a new deal flies every tableau card in from the stock, face-up ones turning over", () => {
    const deal = createGame(createDeal(testSeed(2)));
    const result = entrances(null, deal);
    expect(result.size).toBe(28);
    const lastCard = result.get(cardId(deal.tableau[6]?.faceUp[0] ?? card("1C")));
    expect(lastCard).toEqual({
      fromX: layout.stockX,
      fromY: layout.topRowY,
      delay: 27 * DEAL_STEP_MS,
      flip: true,
    });
    expect(result.get("down-6-0")?.flip).toBe(false);
  });

  test("a drawn card comes from the stock and turns over", () => {
    const before = position({ stock: "5H 9C" });
    const result = entrances(before, play(before, { type: "draw" }));
    expect(result.get("c9")).toEqual({
      fromX: layout.stockX,
      fromY: layout.topRowY,
      delay: 0,
      flip: true,
    });
  });

  test("a revealed tableau card turns over in place", () => {
    const before = position({ columns: ["4D|13S"] });
    const after = play(before, { type: "tableauToTableau", from: 0, to: 1, count: 1 });
    const entrance = entrances(before, after).get("d4");
    expect(entrance?.flip).toBe(true);
    expect(entrance?.fromX).toBe(layout.columnX[0]);
    expect(entrance?.fromY).toBe(layout.tableauY);
  });

  test("a card that was already visible just moves: no entrance", () => {
    const before = position({ waste: "1H 2C 13D" });
    const after = play(before, { type: "wasteToTableau", to: 0 });
    expect(entrances(before, after).size).toBe(0);
  });
});

describe("computeExits", () => {
  test("recycling sends the shown waste cards back to the stock", () => {
    const before = position({ waste: "1C 2C 3C 4C" });
    const result = exits(before, play(before, { type: "recycle" }));
    expect(result.map((p) => p.key)).toEqual(["c2", "c3", "c4"]);
    expect(result.every((p) => p.x === layout.stockX && p.source === null)).toBe(true);
  });

  test("an undone draw sends the card back to the stock", () => {
    const before = position({ stock: "5H 9C" });
    const after = play(before, { type: "draw" });
    expect(exits(after, before).map((p) => p.key)).toEqual(["c9"]);
  });

  test("an undone reveal turns the card face down where it lies", () => {
    const before = position({ columns: ["4D|13S"] });
    const after = play(before, { type: "tableauToTableau", from: 0, to: 1, count: 1 });
    const result = exits(after, before);
    expect(result.map((p) => [p.key, p.x, p.y])).toEqual([
      ["d4", layout.columnX[0], layout.tableauY],
    ]);
  });

  test("ordinary moves have no exits", () => {
    const before = position({ waste: "1H" });
    expect(exits(before, play(before, { type: "wasteToFoundation" }))).toEqual([]);
  });
});

describe("pending cards", () => {
  const stock = toVisibleState(position({ stock: "5H 9C" }));
  const drawn = predictMove(stock, { type: "draw" });
  const viewKeys = { c9: "pending-0-0" };

  test("fly from the stock face down, and do not turn over by themselves", () => {
    const placements = computePlacements(drawn, layout);
    expect(placements.find((p) => p.pending)).toMatchObject({
      key: "pending-0-0",
      card: null,
      source: { pile: "waste" },
    });
    expect(computeEntrances(stock, drawn, placements, layout).get("pending-0-0")).toEqual({
      fromX: layout.stockX,
      fromY: layout.topRowY,
      delay: 0,
      flip: false,
    });
  });

  test("keep their view once the server names them", () => {
    const filled = fillRevealed(drawn, 0, [card("9C")]);
    const placements = computePlacements(filled, layout, { viewKeys });
    expect(placements.find((p) => p.key === "pending-0-0")?.card).toEqual(card("9C"));
    expect(computeEntrances(drawn, filled, placements, layout, viewKeys).size).toBe(0);
    expect(computeExits(drawn, filled, computePlacements(drawn, layout), layout, viewKeys)).toEqual(
      [],
    );
  });

  test("turn over in place in a column", () => {
    const before = toVisibleState(position({ columns: ["4D|13S"] }));
    const after = predictMove(before, { type: "tableauToTableau", from: 0, to: 1, count: 1 });
    const entrance = computeEntrances(before, after, computePlacements(after, layout), layout);
    expect(entrance.get("pending-0-0")).toMatchObject({
      fromX: layout.columnX[0],
      fromY: layout.tableauY,
      flip: false,
    });
  });

  test("go back to the stock when the draw is undone", () => {
    const from = computePlacements(drawn, layout);
    expect(computeExits(drawn, stock, from, layout).map((p) => [p.key, p.x])).toEqual([
      ["pending-0-0", layout.stockX],
    ]);
  });
});

describe("celebrationOrder", () => {
  test("kings first, aces last, each rank once per suit", () => {
    expect(celebrationOrder(card("13C"))).toBe(0);
    expect(celebrationOrder(card("13S"))).toBe(3);
    expect(celebrationOrder(card("1S"))).toBe(51);
  });
});
