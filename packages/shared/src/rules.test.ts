import { describe, expect, test } from "vitest";
import { type Card, RANKS, SUITS } from "./cards.ts";
import {
  applyMove,
  applyMoveToView,
  isMove,
  legalMoves,
  type Move,
  revealCount,
  validateMove,
} from "./rules.ts";
import { type GameState, isCleared, toVisibleState, type VisibleState } from "./state.ts";
import { card, cards, play, position, randomGame } from "./test-helpers.ts";

const COLUMNS = [0, 1, 2, 3, 4, 5, 6];

/** Every well-formed move there is. */
const ALL_MOVES: Move[] = [
  { type: "draw" },
  { type: "recycle" },
  { type: "wasteToFoundation" },
  ...COLUMNS.map((from): Move => ({ type: "tableauToFoundation", from })),
  ...COLUMNS.map((to): Move => ({ type: "wasteToTableau", to })),
  ...SUITS.flatMap((suit) =>
    COLUMNS.map((to): Move => ({ type: "foundationToTableau", suit, to })),
  ),
  ...COLUMNS.flatMap((from) =>
    COLUMNS.flatMap((to) =>
      RANKS.map((count): Move => ({ type: "tableauToTableau", from, to, count })),
    ),
  ),
];

const isRedCard = (c: Card) => ["hearts", "diamonds"].includes(c.suit);

function allCards(state: GameState): string[] {
  const onFoundations = SUITS.flatMap((suit) =>
    RANKS.filter((rank) => rank <= state.foundations[suit]).map((rank) => ({ suit, rank })),
  );
  return [
    ...state.tableau.flatMap((column) => [...column.faceDown, ...column.faceUp]),
    ...state.stock,
    ...state.waste,
    ...onFoundations,
  ].map((c) => `${c.rank} ${c.suit}`);
}

/** Whether the cards go down by one in alternating colors. */
function isRun(column: readonly Card[]): boolean {
  return column.every((upper, index) => {
    const lower = column[index - 1];
    if (lower === undefined) return true;
    return upper.rank === lower.rank - 1 && isRedCard(upper) !== isRedCard(lower);
  });
}

function deepFreeze(value: unknown): void {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
}

describe("drawing and recycling", () => {
  test("draw-1 turns over one card", () => {
    const result = applyMove(position({ stock: "2C 3C 4C", waste: "9H" }), { type: "draw" });
    expect(result).toMatchObject({
      ok: true,
      revealed: [card("4C")],
      state: { stock: cards("2C 3C"), waste: cards("9H 4C"), moveCount: 1 },
    });
  });

  test("draw-3 turns over three cards, the third one ending on top", () => {
    const state = position({ stock: "2C 3C 4C 5C", drawCount: 3 });
    expect(applyMove(state, { type: "draw" })).toMatchObject({
      revealed: cards("5C 4C 3C"),
      state: { stock: cards("2C"), waste: cards("5C 4C 3C") },
    });
  });

  test("draw-3 takes what is left when fewer than three cards remain", () => {
    const state = position({ stock: "2C 3C", drawCount: 3 });
    expect(applyMove(state, { type: "draw" })).toMatchObject({
      revealed: cards("3C 2C"),
      state: { stock: [], waste: cards("3C 2C") },
    });
  });

  test("an empty stock cannot be drawn from", () => {
    expect(validateMove(position({ waste: "2C" }), { type: "draw" })).toBe("noCard");
  });

  test("recycling needs an empty stock and a waste", () => {
    const cardsLeft = position({ stock: "2C", waste: "3C" });
    expect(validateMove(cardsLeft, { type: "recycle" })).toBe("stockNotEmpty");
    expect(validateMove(position({}), { type: "recycle" })).toBe("noCard");
  });

  test.each([1, 3] as const)("every pass repeats the same order, without limit (draw %i)", (n) => {
    const start = position({ stock: "2C 3C 4C 5C 6C 7C 8C", drawCount: n });
    let state = start;
    for (let pass = 0; pass < 50; pass++) {
      while (state.stock.length > 0) state = play(state, { type: "draw" });
      expect(applyMove(state, { type: "recycle" })).toMatchObject({ ok: true, revealed: [] });
      state = play(state, { type: "recycle" });
      expect(state.stock).toEqual(start.stock);
      expect(state.waste).toEqual([]);
    }
  });
});

describe("foundations", () => {
  test("start with an ace and build up in suit", () => {
    let state = position({ waste: "3H 2H 1H" });
    for (const count of [1, 2, 3]) {
      state = play(state, { type: "wasteToFoundation" });
      expect(state.foundations.hearts).toBe(count);
    }
    expect(state.waste).toEqual([]);
  });

  test.each([
    ["2H", {}],
    ["3H", { hearts: 1 }],
    ["2H", { diamonds: 1 }],
    ["1H", { hearts: 1 }],
  ])("refuse %s on %j", (text, foundations) => {
    const state = position({ waste: text, columns: [`|${text}`], foundations });
    expect(validateMove(state, { type: "wasteToFoundation" })).toBe("doesNotFit");
    expect(validateMove(state, { type: "tableauToFoundation", from: 0 })).toBe("doesNotFit");
  });

  test("only take the top card of a column", () => {
    const state = position({ columns: ["|2S 1H"], foundations: { spades: 1 } });
    const after = play(state, { type: "tableauToFoundation", from: 0 });
    expect(after.foundations).toMatchObject({ hearts: 1, spades: 1 });
    expect(after.tableau[0]?.faceUp).toEqual(cards("2S"));
  });

  test("have nothing to take from an empty waste or column", () => {
    expect(validateMove(position({}), { type: "wasteToFoundation" })).toBe("noCard");
    expect(validateMove(position({}), { type: "tableauToFoundation", from: 0 })).toBe("noCard");
  });

  test("give cards back to the tableau", () => {
    const state = position({ columns: ["|6S", "|6D"], foundations: { hearts: 5 } });
    const after = play(state, { type: "foundationToTableau", suit: "hearts", to: 0 });
    expect(after.foundations.hearts).toBe(4);
    expect(after.tableau[0]?.faceUp).toEqual(cards("6S 5H"));
    const refused = (suit: "hearts" | "clubs", to: number) =>
      validateMove(state, { type: "foundationToTableau", suit, to });
    expect(refused("hearts", 1)).toBe("doesNotFit");
    expect(refused("hearts", 2)).toBe("doesNotFit");
    expect(refused("clubs", 0)).toBe("noCard");
  });
});

describe("tableau", () => {
  // Every pair of cards, so no combination of rank and color is left out.
  test("builds down in alternating colors", () => {
    const deck = SUITS.flatMap((suit) => RANKS.map((rank): Card => ({ suit, rank })));
    for (const target of deck) {
      for (const moved of deck) {
        const state: GameState = {
          ...position({}),
          tableau: [[target], [moved], [], [], [], [], []].map((faceUp) => ({
            faceDown: [],
            faceUp,
          })),
          waste: [moved],
        };
        const fits = moved.rank + 1 === target.rank && isRedCard(moved) !== isRedCard(target);
        const expected = fits ? null : "doesNotFit";
        const fromColumn: Move = { type: "tableauToTableau", from: 1, to: 0, count: 1 };
        expect(validateMove(state, { type: "wasteToTableau", to: 0 })).toBe(expected);
        expect(validateMove(state, fromColumn)).toBe(expected);
      }
    }
  });

  test("only takes a king on an empty column", () => {
    for (const rank of RANKS) {
      const state = position({ waste: `${rank}S` });
      const expected = rank === 13 ? null : "doesNotFit";
      expect(validateMove(state, { type: "wasteToTableau", to: 3 })).toBe(expected);
    }
  });

  test("moves a whole run or part of it", () => {
    const state = position({ columns: ["4C 5C|9S 8H 7S", "|9C", "|10D", "|8D"] });
    const part = play(state, { type: "tableauToTableau", from: 0, to: 1, count: 2 });
    expect(part.tableau[0]).toEqual({ faceDown: cards("4C 5C"), faceUp: cards("9S") });
    expect(part.tableau[1]?.faceUp).toEqual(cards("9C 8H 7S"));
    const whole = play(state, { type: "tableauToTableau", from: 0, to: 2, count: 3 });
    expect(whole.tableau[2]?.faceUp).toEqual(cards("10D 9S 8H 7S"));
    const one = play(state, { type: "tableauToTableau", from: 0, to: 3, count: 1 });
    expect(one.tableau[3]?.faceUp).toEqual(cards("8D 7S"));
  });

  test("checks the bottom card of the moved run, not the top one", () => {
    const state = position({ columns: ["|9S 8H 7S", "|8D"] });
    const move: Move = { type: "tableauToTableau", from: 0, to: 1, count: 2 };
    expect(validateMove(state, move)).toBe("doesNotFit");
  });

  test("never moves face-down cards", () => {
    const state = position({ columns: ["9S|8H", "|10D"] });
    const move: Move = { type: "tableauToTableau", from: 0, to: 1, count: 2 };
    expect(validateMove(state, move)).toBe("noCard");
  });

  test("does not move a run onto its own column", () => {
    const state = position({ columns: ["|9S 8H 7S"] });
    for (const count of [1, 2, 3]) {
      const move: Move = { type: "tableauToTableau", from: 0, to: 0, count };
      expect(validateMove(state, move)).toBe("doesNotFit");
    }
  });

  test("turns over the next card when the last face-up card leaves", () => {
    const state = position({ columns: ["4C 5C|1S", "2H 3D|8H", "|9C"] });
    expect(applyMove(state, { type: "tableauToFoundation", from: 0 })).toMatchObject({
      revealed: cards("5C"),
      state: { tableau: { 0: { faceDown: cards("4C"), faceUp: cards("5C") } } },
    });
    const toColumn: Move = { type: "tableauToTableau", from: 1, to: 2, count: 1 };
    expect(applyMove(state, toColumn)).toMatchObject({
      revealed: cards("3D"),
      state: { tableau: { 1: { faceDown: cards("2H"), faceUp: cards("3D") } } },
    });
  });

  test("leaves an empty column when no face-down card is left", () => {
    const state = position({ columns: ["|1S"] });
    expect(applyMove(state, { type: "tableauToFoundation", from: 0 })).toMatchObject({
      revealed: [],
      state: { tableau: { 0: { faceDown: [], faceUp: [] } } },
    });
  });
});

describe("untrusted moves", () => {
  const bad: unknown[] = [
    null,
    undefined,
    "draw",
    42,
    [],
    {},
    { type: "win" },
    { type: "toString" },
    { type: "draw", extra: 1 },
    { type: "wasteToTableau" },
    { type: "wasteToTableau", to: 7 },
    { type: "wasteToTableau", to: -1 },
    { type: "wasteToTableau", to: "0" },
    { type: "wasteToTableau", to: 0.5 },
    { type: "wasteToTableau", to: Number.NaN },
    { type: "tableauToFoundation", from: null },
    { type: "tableauToTableau", from: 0, to: 1 },
    { type: "tableauToTableau", from: 0, to: 1, count: 0 },
    { type: "tableauToTableau", from: 0, to: 1, count: -1 },
    { type: "tableauToTableau", from: 0, to: 1, count: 14 },
    { type: "tableauToTableau", from: 0, to: 1, count: Number.POSITIVE_INFINITY },
    { type: "foundationToTableau", suit: "__proto__", to: 0 },
    { type: "foundationToTableau", suit: "stars", to: 0 },
  ];

  test.each(bad.map((move) => ({ move })))("refuses $move without crashing", ({ move }) => {
    const state = position({ columns: ["|1S", "|2H"], stock: "3C" });
    expect(isMove(move)).toBe(false);
    expect(validateMove(state, move as Move)).toBe("malformed");
    expect(applyMove(state, move as Move)).toEqual({ ok: false, reason: "malformed" });
  });

  test("accepts every well-formed move after a trip through JSON", () => {
    for (const move of ALL_MOVES) expect(isMove(JSON.parse(JSON.stringify(move)))).toBe(true);
  });
});

describe.each([1, 3] as const)("in random games (draw %i)", (drawCount) => {
  const games = Array.from({ length: 60 }, (_, game) => game);

  test("cards are never lost, duplicated or left covered", () => {
    for (const game of games) {
      for (const { before, after } of randomGame(game, drawCount, 200)) {
        // One `expect` per position: thousands of them are what makes tests slow.
        const found = allCards(after);
        const problems = [
          found.length !== 52 && "wrong number of cards",
          new Set(found).size !== 52 && "duplicate card",
          after.moveCount !== before.moveCount + 1 && "wrong move count",
          after.tableau.some((c) => c.faceDown.length > 0 && c.faceUp.length === 0) && "covered",
          !after.tableau.every((c) => isRun(c.faceUp)) && "not a run",
        ].filter(Boolean);
        expect(problems).toEqual([]);
      }
    }
  });

  test("the player's view gives the same verdict as the full game for every move", () => {
    const sorted = (moves: Move[]) => moves.map((move) => JSON.stringify(move)).sort();
    for (const game of games.slice(0, 12)) {
      for (const { after } of randomGame(game, drawCount, 100)) {
        const view = toVisibleState(after);
        const verdicts = ALL_MOVES.map((move) => validateMove(after, move));
        expect(ALL_MOVES.map((move) => validateMove(view, move))).toEqual(verdicts);
        const legal = sorted(ALL_MOVES.filter((_, index) => verdicts[index] === null));
        expect(sorted(legalMoves(after))).toEqual(legal);
        expect(sorted(legalMoves(view))).toEqual(legal);
      }
    }
  });

  test("a client that only gets revealed cards stays in step with the server", () => {
    for (const game of games) {
      let view: VisibleState | undefined;
      for (const { before, move, after, revealed } of randomGame(game, drawCount, 200)) {
        view ??= toVisibleState(before);
        expect(revealCount(view, move)).toBe(revealed.length);
        view = applyMoveToView(view, move, JSON.parse(JSON.stringify(revealed)));
        expect(JSON.stringify(view)).toBe(JSON.stringify(toVisibleState(after)));
      }
    }
  });

  test("moves never change the state they are played on", () => {
    for (const game of games.slice(0, 10)) {
      for (const { before, move } of randomGame(game, drawCount, 100)) {
        deepFreeze(before);
        expect(() => applyMove(before, move)).not.toThrow();
      }
    }
  });
});

describe("applyMoveToView", () => {
  const view = toVisibleState(position({ stock: "2C", columns: ["3C|1S", "|5D"] }));

  test("refuses illegal moves", () => {
    expect(() => applyMoveToView(view, { type: "recycle" })).toThrow("stockNotEmpty");
  });

  test("refuses a wrong number of revealed cards", () => {
    const toFoundation: Move = { type: "tableauToFoundation", from: 0 };
    expect(() => applyMoveToView(view, { type: "draw" })).toThrow("Expected 1 revealed cards");
    expect(() => applyMoveToView(view, toFoundation, cards("3C 4C"))).toThrow("got 2");
  });
});

test("a whole game can be played to the end", () => {
  let state = position({
    columns: [
      "|13H 12C 11H 10C 9H 8C 7H 6C 5H 4C 3H 2C 1H",
      "|13C 12H 11C 10H 9C 8H 7C 6H 5C 4H 3C 2H 1C",
    ],
    stock: "13S 13D 12S 12D 11S 11D 10S 10D 9S 9D 8S 8D 7S 7D 6S 6D 5S 5D 4S 4D 3S 3D 2S 2D 1S 1D",
  });
  expect(new Set(allCards(state)).size).toBe(52);
  while (!isCleared(state)) {
    const legal = legalMoves(state);
    const move =
      legal.find((candidate) => candidate.type.endsWith("ToFoundation")) ??
      legal.find((candidate) => candidate.type === "draw");
    if (move === undefined) throw new Error("Stuck");
    state = play(state, move);
  }
  expect(legalMoves(state).every((move) => move.type === "foundationToTableau")).toBe(true);
});
