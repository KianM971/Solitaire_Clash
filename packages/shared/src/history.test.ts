import { expect, test } from "vitest";
import { addToHistory, startHistory, UNDO_LIMIT, undoLast } from "./history.ts";
import type { GameState } from "./state.ts";
import { randomGame } from "./test-helpers.ts";

const withoutCount = ({ moveCount: _, ...rest }: GameState) => rest;

test.each([1, 3] as const)("undoing everything leads back to the deal (draw %i)", (drawCount) => {
  for (let game = 0; game < 20; game++) {
    const steps = [...randomGame(game, drawCount, 100)];
    const first = steps[0]?.before as GameState;
    let history = startHistory(first);
    for (const { after } of steps) history = addToHistory(history, after);

    for (const { before } of steps.toReversed()) {
      const undone = undoLast(history);
      if (undone === null) throw new Error("Nothing to undo");
      expect(undone.state.moveCount).toBe(history.state.moveCount + 1);
      expect(withoutCount(undone.state)).toEqual(withoutCount(before));
      history = undone;
    }
    expect(undoLast(history)).toBeNull();
    expect(history.state.moveCount).toBe(steps.length * 2);
  }
});

test("a move after an undo replaces the undone one", () => {
  const at = (moveCount: number, name: string) => ({ moveCount, name });
  let history = addToHistory(startHistory(at(0, "deal")), at(1, "a"));
  history = undoLast(history) ?? history;
  history = addToHistory(history, at(3, "b"));
  expect(undoLast(history)).toEqual({ state: at(4, "deal"), past: [] });
});

test("keeps only the last states", () => {
  let history = startHistory({ moveCount: 0 });
  for (let count = 1; count <= UNDO_LIMIT + 5; count++) {
    history = addToHistory(history, { moveCount: count });
  }
  expect(history.past).toHaveLength(UNDO_LIMIT);
  expect(history.past[0]).toEqual({ moveCount: 5 });
});
