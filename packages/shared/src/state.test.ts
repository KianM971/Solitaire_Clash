import { describe, expect, test } from "vitest";
import type { Card, Suit } from "./cards.ts";
import { createDeal } from "./deal.ts";
import { createRandom, shuffle } from "./random.ts";
import { applyMove } from "./rules.ts";
import {
  createGame,
  foundationCount,
  type GameState,
  isCleared,
  toBoardShape,
  toVisibleState,
  type VisibleState,
} from "./state.ts";
import { position, randomGame, testSeed } from "./test-helpers.ts";

/** Every value in a nested structure, with its path. */
function leaves(value: unknown, path = ""): string[] {
  if (typeof value !== "object" || value === null) return [`${path}=${String(value)}`];
  return Object.entries(value).flatMap(([key, child]) => leaves(child, `${path}.${key}`));
}

/** The same position with the hidden cards in a different arrangement. */
function rearrangeHidden(state: GameState, seed: number): GameState {
  const hidden = [...state.tableau.flatMap((column) => column.faceDown), ...state.stock];
  const shuffled = shuffle(hidden, createRandom(testSeed(seed)));
  const take = (count: number) => shuffled.splice(0, count);
  return {
    ...state,
    tableau: state.tableau.map((column) => ({
      faceDown: take(column.faceDown.length),
      faceUp: column.faceUp,
    })),
    stock: take(state.stock.length),
  };
}

describe("createGame", () => {
  const deck = createDeal(testSeed(3));
  const game = createGame(deck);

  test("deals 1 to 7 cards with only the top one face up", () => {
    expect(game.tableau.map((column) => column.faceDown.length)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(game.tableau.map((column) => column.faceUp.length)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(game.stock).toHaveLength(24);
    expect(game.waste).toEqual([]);
    expect(foundationCount(game)).toBe(0);
    expect(game.moveCount).toBe(0);
  });

  test("deals row by row and draws the rest in deck order", () => {
    expect(game.tableau[0]?.faceUp).toEqual([deck[0]]);
    expect(game.tableau[1]?.faceDown).toEqual([deck[1]]);
    expect(game.tableau[1]?.faceUp).toEqual([deck[7]]);
    expect(game.tableau[6]?.faceUp).toEqual([deck[27]]);
    expect(game.stock.at(-1)).toEqual(deck[28]);
    expect(game.stock[0]).toEqual(deck[51]);
  });

  test("draws one card at a time unless told otherwise", () => {
    expect(game.settings).toEqual({ drawCount: 1 });
    expect(createGame(deck, { drawCount: 3 }).settings).toEqual({ drawCount: 3 });
  });

  test("refuses an incomplete deck", () => {
    expect(() => createGame(deck.slice(1))).toThrow("52");
  });
});

describe("toVisibleState", () => {
  test("has only the allowed fields", () => {
    const view = toVisibleState(createGame(createDeal(testSeed(3))));
    expect(Object.keys(view).sort()).toEqual([
      "foundations",
      "moveCount",
      "settings",
      "stockCount",
      "tableau",
      "waste",
    ]);
    for (const column of view.tableau) {
      expect(Object.keys(column).sort()).toEqual(["faceDownCount", "faceUp"]);
    }
  });

  test("does not pass on extra fields such as a seed", () => {
    const game = createGame(createDeal(testSeed(3)));
    const careless = {
      ...game,
      seed: "SECRET",
      settings: { ...game.settings, seed: "SECRET" },
      tableau: game.tableau.map((column) => ({ ...column, seed: "SECRET" })),
    };
    expect(JSON.stringify(toVisibleState(careless))).not.toContain("SECRET");
  });

  test.each([1, 3] as const)("is independent of every hidden card (draw %i)", (drawCount) => {
    for (let game = 0; game < 40; game++) {
      for (const { after } of randomGame(game, drawCount, 150)) {
        const other = rearrangeHidden(after, game);
        expect(JSON.stringify(toVisibleState(other))).toBe(JSON.stringify(toVisibleState(after)));
      }
    }
  });

  test("contains exactly the face-up cards", () => {
    for (let game = 0; game < 40; game++) {
      for (const { after } of randomGame(game, 1, 150)) {
        const suits = leaves(toVisibleState(after)).filter((leaf) => leaf.includes(".suit="));
        const faceUp = after.tableau.reduce((sum, column) => sum + column.faceUp.length, 0);
        expect(suits).toHaveLength(faceUp + after.waste.length);
      }
    }
  });

  test("hides drawn cards again after a recycle", () => {
    const recycled = applyMove(position({ waste: "5C 6D 7H" }), { type: "recycle" });
    if (!recycled.ok) throw new Error(recycled.reason);
    const view = toVisibleState(recycled.state);
    expect(view.stockCount).toBe(3);
    expect(view.waste).toEqual([]);
    expect(leaves(view).some((leaf) => leaf.includes(".suit="))).toBe(false);
  });

  test("cannot be replaced by the full state by mistake", () => {
    const send = (_: VisibleState) => {};
    // @ts-expect-error The full state must not type-check as the visible state.
    send(createGame(createDeal(testSeed(3))));
  });
});

describe("toBoardShape", () => {
  test("has only the total and the face-down counts, so single moves cannot be told apart", () => {
    const game = createGame(createDeal(testSeed(3)));
    expect(toBoardShape(game)).toStrictEqual({
      foundationCount: 0,
      faceDownCounts: [0, 1, 2, 3, 4, 5, 6],
    });
    const drawn = applyMove(game, { type: "draw" });
    if (!drawn.ok) throw new Error(drawn.reason);
    expect(toBoardShape(drawn.state)).toEqual(toBoardShape(game));
  });

  test("contains only numbers", () => {
    for (const { after } of randomGame(1, 1, 150)) {
      for (const leaf of leaves(toBoardShape(after))) expect(leaf).toMatch(/=\d+$/);
    }
  });

  test("is the same whatever the cards are", () => {
    const other: Record<Suit, Suit> = {
      clubs: "diamonds",
      diamonds: "hearts",
      hearts: "spades",
      spades: "clubs",
    };
    const change = (cards: readonly Card[]) =>
      cards.map(({ suit, rank }) => ({ suit: other[suit], rank })).reverse();
    for (const { after } of randomGame(2, 1, 150)) {
      const { clubs, diamonds, hearts, spades } = after.foundations;
      const changed: GameState = {
        ...after,
        tableau: after.tableau.map((column) => ({
          faceDown: change(column.faceDown),
          faceUp: change(column.faceUp),
        })),
        foundations: { diamonds: clubs, hearts: diamonds, spades: hearts, clubs: spades },
        stock: change(after.stock),
        waste: change(after.waste),
      };
      expect(toBoardShape(changed)).toEqual(toBoardShape(after));
    }
  });
});

test("a game is cleared only with all 52 cards on the foundations", () => {
  const all = { clubs: 13, diamonds: 13, hearts: 13, spades: 13 };
  expect(isCleared(position({ foundations: all }))).toBe(true);
  expect(isCleared(toVisibleState(position({ foundations: all })))).toBe(true);
  expect(isCleared(position({ foundations: { ...all, clubs: 12 }, waste: "13C" }))).toBe(false);
});
