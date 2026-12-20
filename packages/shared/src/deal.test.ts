import { describe, expect, test } from "vitest";
import { createDeck, isRed, SUITS, type Suit } from "./cards.ts";
import { createDeal, DEAL_TRANSFORMS, NO_TRANSFORM, transformSuit } from "./deal.ts";
import type { Move } from "./rules.ts";
import { createGame, type GameState, toVisibleState } from "./state.ts";
import { play, randomGame, testSeed } from "./test-helpers.ts";

const key = (card: { suit: string; rank: number }) => `${card.rank}${card.suit[0]}`;

describe("createDeal", () => {
  test("never changes for a given seed, because stored seeds must keep their deal", () => {
    expect(createDeal(testSeed(1)).map(key).join(" ")).toMatchInlineSnapshot(
      `"3s 3d 1c 12h 8d 2s 2c 13s 5c 4h 4d 11s 10h 6s 7d 8s 13c 9d 1h 3c 11d 5h 2h 2d 10d 1d 6h 11c 3h 13h 7h 9s 12d 7s 12s 7c 8c 4s 9h 12c 5d 10s 6d 4c 1s 6c 11h 5s 10c 8h 9c 13d"`,
    );
  });

  test("gives both players of a match the same deal", () => {
    for (const transform of DEAL_TRANSFORMS) {
      const one = createGame(createDeal(testSeed(5), transform));
      const two = createGame(createDeal(testSeed(5), transform));
      expect(one).toEqual(two);
      expect(toVisibleState(one)).toEqual(toVisibleState(two));
    }
  });

  test("always contains the 52 different cards", () => {
    const deck = createDeck().map(key).sort();
    expect(new Set(deck).size).toBe(52);
    for (let seed = 0; seed < 200; seed++) {
      const transform = DEAL_TRANSFORMS[seed % 8];
      expect(createDeal(testSeed(seed), transform).map(key).sort()).toEqual(deck);
    }
  });

  test("gives different deals for different seeds", () => {
    const deals = Array.from({ length: 500 }, (_, seed) =>
      createDeal(testSeed(seed)).map(key).join(),
    );
    expect(new Set(deals).size).toBe(500);
  });
});

describe("deal transforms", () => {
  const mapped = (transform: typeof NO_TRANSFORM) =>
    SUITS.map((suit) => transformSuit(suit, transform)).join(" ");

  test("are the 8 different swaps, including no swap", () => {
    expect(new Set(DEAL_TRANSFORMS.map(mapped)).size).toBe(8);
    expect(DEAL_TRANSFORMS).toContainEqual(NO_TRANSFORM);
  });

  test("swap the suits named in the guide", () => {
    expect(mapped(NO_TRANSFORM)).toBe("clubs diamonds hearts spades");
    expect(mapped({ ...NO_TRANSFORM, swapRedSuits: true })).toBe("clubs hearts diamonds spades");
    expect(mapped({ ...NO_TRANSFORM, swapBlackSuits: true })).toBe("spades diamonds hearts clubs");
    expect(mapped({ ...NO_TRANSFORM, swapColors: true })).toBe("diamonds clubs spades hearts");
  });

  test("keep suits of one color together", () => {
    for (const transform of DEAL_TRANSFORMS) {
      const red = (suit: Suit) => isRed(transformSuit(suit, transform));
      expect(red("hearts")).toBe(red("diamonds"));
      expect(red("clubs")).toBe(red("spades"));
      expect(red("hearts")).not.toBe(red("clubs"));
    }
  });

  test("do not change how a deal plays, so a solvable deal stays solvable", () => {
    for (const transform of DEAL_TRANSFORMS) {
      for (let game = 0; game < 5; game++) {
        let swapped: GameState = createGame(createDeal(testSeed(game), transform));
        for (const { move, after } of randomGame(game, 1, 200)) {
          const swappedMove: Move =
            move.type === "foundationToTableau"
              ? { ...move, suit: transformSuit(move.suit, transform) }
              : move;
          swapped = play(swapped, swappedMove);
          const counts = SUITS.map((suit) => swapped.foundations[transformSuit(suit, transform)]);
          expect(counts.join()).toBe(SUITS.map((suit) => after.foundations[suit]).join());
        }
      }
    }
  });
});
