import {
  applyMove,
  type GameState,
  isCleared,
  legalMoves,
  type Move,
} from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { createLayout, NOT_IN_TABLEAU, toPosition } from "./compact.ts";
import { SCORINGS, Search } from "./search.ts";
import { createSolver, toSharedMoves } from "./solve.ts";
import { play, randomGame, testGame } from "./test-helpers.ts";

/** Tries everything with nothing but the shared engine. Null if there are too many positions. */
function canBeWon(start: GameState, limit: number): boolean | null {
  const key = (state: GameState) =>
    JSON.stringify([
      state.tableau.map((column) => JSON.stringify(column)).sort(),
      state.foundations,
      state.stock,
      state.waste,
    ]);
  const seen = new Set([key(start)]);
  const open = [start];
  for (let state = open.pop(); state !== undefined; state = open.pop()) {
    if (isCleared(state)) return true;
    const isLast = (move: Move) => (move.type.endsWith("ToFoundation") ? 1 : 0);
    for (const move of legalMoves(state).sort((a, b) => isLast(a) - isLast(b))) {
      const next = play(state, move);
      const nextKey = key(next);
      if (seen.has(nextKey)) continue;
      if (seen.size === limit) return null;
      seen.add(nextKey);
      open.push(next);
    }
  }
  return false;
}

/** Every `every`th state of some random games. */
function randomStates(games: number, drawCount: 1 | 3, every: number): GameState[] {
  return Array.from({ length: games }, (_, number) =>
    [...randomGame(number, drawCount, 120)]
      .filter((_, index) => index % every === every - 1)
      .map(({ after }) => after),
  ).flat();
}

describe.each([1, 3] as const)("solver (draw %i)", (drawCount) => {
  const solver = createSolver(10_000);

  test("wins are legal from the first move to the last", () => {
    let solved = 0;
    for (let number = 0; number < 40; number++) {
      const result = solver.solve(testGame(number, drawCount));
      if (result.outcome !== "solvable") continue;
      solved++;
      let state = testGame(number, drawCount);
      for (const move of result.moves) {
        const played = applyMove(state, move);
        if (!played.ok) throw new Error(played.reason);
        state = played.state;
      }
      expect(isCleared(state)).toBe(true);
    }
    expect(solved).toBeGreaterThan(15);
  });

  test("agrees with trying everything on the shared engine", () => {
    // Random play rarely leads to a win, so add positions late in won games.
    const late = Array.from({ length: 40 }, (_, number) => {
      const start = testGame(number, drawCount);
      const result = solver.solve(start);
      if (result.outcome !== "solvable") return [];
      return [result.moves.slice(0, -25).reduce(play, start)];
    }).flat();
    const agreed = { solvable: 0, unsolvable: 0 };
    for (const state of [...late, ...randomStates(60, drawCount, 20)]) {
      const won = canBeWon(state, 300);
      if (won === null) continue;
      const expected = won ? "solvable" : "unsolvable";
      expect(solver.solve(state).outcome).toBe(expected);
      agreed[expected]++;
    }
    expect(agreed.solvable).toBeGreaterThan(10);
    expect(agreed.unsolvable).toBeGreaterThan(0);
  }, 20_000);

  test("leaving out useless moves never changes the answer", () => {
    const search = new Search(5_000);
    const agreed = { solved: 0, unsolvable: 0 };
    for (const state of randomStates(60, drawCount, 20)) {
      const layout = createLayout(state);
      const answer = (prune: boolean) =>
        search.run(layout, toPosition(state, layout), state.waste.length, SCORINGS[0], prune)
          .outcome;
      const all = answer(false);
      const pruned = answer(true);
      if (all === "unknown" || pruned === "unknown") continue;
      expect(pruned).toBe(all);
      agreed[all]++;
    }
    expect(Math.min(agreed.solved, agreed.unsolvable)).toBeGreaterThan(10);
  }, 20_000);
});

test.each([
  { number: 44, drawCount: 1 },
  { number: 46, drawCount: 3 },
  { number: 296, drawCount: 3 },
] as const)("proves deal $number unsolvable (draw $drawCount)", ({ number, drawCount }) => {
  const game = testGame(number, drawCount);
  const layout = createLayout(game);
  expect(createSolver().solve(game)).toMatchObject({ outcome: "unsolvable" });
  const all = new Search(500_000).run(layout, toPosition(game, layout), 0, SCORINGS[0], false);
  expect(all.outcome).toBe("unsolvable");
});

test("says unknown, and gives no moves, when the limit is too low", () => {
  expect(createSolver(50).solve(testGame(0))).toEqual({ outcome: "unknown", positions: 150 });
  expect(() => createSolver(0)).toThrow("limit");
});

test("gives the same result every time, also after other deals", () => {
  const solver = createSolver(10_000);
  const first = solver.solve(testGame(0));
  solver.solve(testGame(1));
  expect(solver.solve(testGame(0))).toEqual(first);
  expect(createSolver(10_000).solve(testGame(0))).toEqual(first);
});

describe("toSharedMoves refuses", () => {
  const game = testGame(0);
  const line = () => {
    const layout = createLayout(game);
    const result = new Search(20_000).run(layout, toPosition(game, layout), 0);
    if (result.outcome !== "solved") throw new Error("This deal should be solvable");
    return result.line;
  };

  test("a line that stops before the game is cleared", () => {
    expect(toSharedMoves(game, line()).length).toBeGreaterThan(52);
    expect(() => toSharedMoves(game, line().slice(0, -1))).toThrow("does not clear");
  });

  test("a line with an illegal move", () => {
    const king = 48;
    const bad = [king * 4 + NOT_IN_TABLEAU, ...line()];
    expect(() => toSharedMoves(game, bad)).toThrow("illegal move");
  });
});
