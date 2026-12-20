import {
  createDeal,
  createGame,
  legalMoves,
  revealCount,
  toVisibleState,
} from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import { dealWithQuietMove, seedNumber } from "../../testing/deals.ts";
import { movesFrom, moveTo, tapMove } from "./boardInput.ts";

describe("board input", () => {
  it("only ever returns moves the engine lists as legal", () => {
    for (let number = 1; number < 30; number++) {
      const view = toVisibleState(createGame(createDeal(seedNumber(number))));
      const legal = legalMoves(view).map((move) => JSON.stringify(move));
      for (let column = 0; column < 7; column++) {
        const move = tapMove(view, { kind: "tableau", column, count: 1 });
        if (move !== null) expect(legal).toContain(JSON.stringify(move));
      }
      expect(tapMove(view, { kind: "stock" })).toEqual({ type: "draw" });
    }
  });

  it("finds the quiet opening move from its source and target", () => {
    const deal = dealWithQuietMove();
    const move = deal.quietMove;
    expect(revealCount(deal.view, move)).toBe(0);
    if (move.type === "tableauToTableau") {
      const source = { kind: "tableau", column: move.from, count: move.count } as const;
      expect(movesFrom(deal.view, source)).toContainEqual(move);
      expect(moveTo(deal.view, source, { kind: "tableau", column: move.to })).toEqual(move);
    } else if (move.type === "tableauToFoundation") {
      const source = { kind: "tableau", column: move.from, count: 1 } as const;
      expect(moveTo(deal.view, source, { kind: "foundation" })).toEqual(move);
      expect(tapMove(deal.view, source)).toEqual(move);
    }
  });

  it("never moves a foundation card on a plain tap", () => {
    const deal = dealWithQuietMove();
    expect(tapMove(deal.view, { kind: "foundation", suit: "hearts" })).toBeNull();
  });
});
