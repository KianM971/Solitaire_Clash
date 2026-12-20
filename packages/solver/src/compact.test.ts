import { type Card, type GameState, legalMoves, type Move } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import {
  AT_BASE,
  CompactGame,
  type CompactMove,
  createLayout,
  drawsNeeded,
  fromCardId,
  NOT_IN_TABLEAU,
  ON_FIRST,
  toCardId,
  toPosition,
} from "./compact.ts";
import { play, randomGame, testGame } from "./test-helpers.ts";

const topOf = (cards: readonly Card[] | undefined) => cards?.at(-1) as Card;

/** The same move in compact form, or null for draws and recycles. */
function toCompactMove(state: GameState, move: Move): CompactMove | null {
  const column = (index: number) => state.tableau[index]?.faceUp;
  const onto = (card: Card, to: number) => {
    const parent = column(to)?.at(-1);
    const place = parent === undefined ? AT_BASE : ON_FIRST + (toCardId(parent) & 1);
    return toCardId(card) * 4 + place;
  };
  switch (move.type) {
    case "draw":
    case "recycle":
      return null;
    case "wasteToFoundation":
      return toCardId(topOf(state.waste)) * 4 + NOT_IN_TABLEAU;
    case "tableauToFoundation":
      return toCardId(topOf(column(move.from))) * 4 + NOT_IN_TABLEAU;
    case "wasteToTableau":
      return onto(topOf(state.waste), move.to);
    case "tableauToTableau":
      return onto(column(move.from)?.at(-move.count) as Card, move.to);
    case "foundationToTableau": {
      const rank = state.foundations[move.suit] as Card["rank"];
      return onto({ suit: move.suit, rank }, move.to);
    }
  }
}

/** Every move the shared engine allows now or after only drawing and recycling. */
function sharedMoves(start: GameState): CompactMove[] {
  const found = new Set<CompactMove>();
  let state = start;
  for (let step = 0; step < 60; step++) {
    for (const move of legalMoves(state)) {
      // A king going from one empty column to another changes nothing, so the solver leaves it out.
      if (move.type === "tableauToTableau") {
        const from = state.tableau[move.from];
        const wholeColumn = from?.faceDown.length === 0 && from.faceUp.length === move.count;
        if (wholeColumn && state.tableau[move.to]?.faceUp.length === 0) continue;
      }
      const compactMove = toCompactMove(state, move);
      if (compactMove !== null) found.add(compactMove);
    }
    const next = legalMoves(state).find(({ type }) => type === "draw" || type === "recycle");
    if (next === undefined) break;
    state = play(state, next);
  }
  return [...found].sort((a, b) => a - b);
}

test("every card has its own id, and black and red are two apart", () => {
  const cards = Array.from({ length: 52 }, (_, id) => fromCardId(id));
  expect(new Set(cards.map((card) => JSON.stringify(card))).size).toBe(52);
  for (const [id, card] of cards.entries()) {
    expect(toCardId(card)).toBe(id);
    expect((id & 2) !== 0).toBe(card.suit === "hearts" || card.suit === "diamonds");
  }
});

describe.each([1, 3] as const)("on random games (draw %i)", (drawCount) => {
  test("allows exactly the moves of the shared engine", () => {
    let compared = 0;
    for (let number = 0; number < 25; number++) {
      const layout = createLayout(testGame(number, drawCount));
      const game = new CompactGame(layout);
      let step = 0;
      for (const { after } of randomGame(number, drawCount, 150)) {
        if (step++ % 8 !== 0) continue;
        game.load(toPosition(after, layout));
        game.findMoves(false);
        const moves = [...new Set(game.moves)].sort((a, b) => a - b);
        expect(moves.join()).toBe(sharedMoves(after).join());
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(400);
  });

  test("plays a move to the same position as the shared engine", () => {
    for (let number = 0; number < 50; number++) {
      const layout = createLayout(testGame(number, drawCount));
      const game = new CompactGame(layout);
      const result = new Uint32Array(4);
      for (const { before, move, after } of randomGame(number, drawCount, 200)) {
        const compactMove = toCompactMove(before, move);
        if (compactMove === null) continue;
        game.load(toPosition(before, layout));
        game.play(compactMove, result);
        // The card to use next is not part of the game state, so leave it out.
        const mustUseBits = drawCount === 1 ? 0xff00_0000 : 0x0700_0000;
        result[3] = (result[3] as number) & ~mustUseBits;
        expect(result.join()).toBe(toPosition(after, layout).join());

        game.load(result);
        const hidden = after.tableau.reduce((sum, column) => sum + column.faceDown.length, 0);
        expect(game.faceDownCount).toBe(hidden);
        expect(game.talon).toHaveLength(after.stock.length + after.waste.length);
      }
    }
  });

  test("counts the draws and recycles to a talon card", () => {
    const wrong: string[] = [];
    for (let talonSize = 1; talonSize <= 24; talonSize++) {
      for (let start = 0; start <= talonSize; start++) {
        const reached = new Set<number>();
        let waste = start;
        for (let steps = 0; steps < 60; steps++) {
          if (waste > 0 && !reached.has(waste)) {
            reached.add(waste);
            const answer = drawsNeeded(waste - 1, start, talonSize, drawCount);
            if (answer !== steps) wrong.push(`${talonSize} ${start} ${waste}: ${answer}`);
          }
          waste = waste === talonSize ? 0 : Math.min(waste + drawCount, talonSize);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
