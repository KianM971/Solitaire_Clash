import {
  DEFAULT_SETTINGS,
  foundationCount,
  type Move,
  toVisibleState,
} from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { position, testSeed } from "../../test/positions";
import { stockTapMove, tapMove } from "../board/moveIntents";
import {
  canUndo,
  elapsedMs,
  isWon,
  playMove,
  type SinglePlayerGame,
  startGame,
  undo,
} from "./game";

function mustPlay(game: SinglePlayerGame, move: Move, now = 0): SinglePlayerGame {
  const result = playMove(game, move, now);
  if (!result.ok) throw new Error(`${JSON.stringify(move)} rejected: ${result.reason}`);
  return result.game;
}

/** One move from a win: everything is on the foundations except the king of spades. */
function almostWon(): SinglePlayerGame {
  return {
    seed: testSeed(1),
    state: position({
      foundations: { clubs: 13, diamonds: 13, hearts: 13, spades: 12 },
      columns: ["|13S"],
    }),
    history: [],
    startedAt: 1_000,
    finishedAt: null,
  };
}

describe("startGame", () => {
  test("deals the seed's deal with the engine's default settings", () => {
    const game = startGame(testSeed(7));
    const view = toVisibleState(game.state);
    expect(view.settings).toEqual(DEFAULT_SETTINGS);
    expect(view.tableau.map((column) => column.faceDownCount)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(view.tableau.every((column) => column.faceUp.length === 1)).toBe(true);
    expect(view.stockCount).toBe(24);
    expect(game.history).toEqual([]);
    expect(game.startedAt).toBeNull();
  });

  test("gives the same deal for the same seed", () => {
    expect(startGame(testSeed(3)).state).toEqual(startGame(testSeed(3)).state);
    expect(startGame(testSeed(3)).state).not.toEqual(startGame(testSeed(4)).state);
  });

  test("passes other settings to the engine", () => {
    expect(startGame(testSeed(3), { drawCount: 3 }).state.settings.drawCount).toBe(3);
  });
});

describe("playMove", () => {
  test("plays a legal move, records history and starts the clock", () => {
    const game = startGame(testSeed(7));
    const result = playMove(game, { type: "draw" }, 5_000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.revealed).toHaveLength(1);
    expect(result.game.state.stock).toHaveLength(23);
    expect(result.game.history).toEqual([game.state]);
    expect(result.game.startedAt).toBe(5_000);
    expect(mustPlay(result.game, { type: "draw" }, 9_000).startedAt).toBe(5_000);
  });

  test("rejects an illegal move and leaves the game alone", () => {
    const game = startGame(testSeed(7));
    expect(playMove(game, { type: "recycle" }, 0)).toEqual({ ok: false, reason: "stockNotEmpty" });
    expect(game.history).toEqual([]);
  });

  test("finishes when the deal is cleared and accepts no moves after", () => {
    const won = mustPlay(almostWon(), { type: "tableauToFoundation", from: 0 }, 61_000);
    expect(isWon(won)).toBe(true);
    expect(won.finishedAt).toBe(61_000);
    expect(foundationCount(won.state)).toBe(52);
    expect(playMove(won, { type: "draw" }, 62_000)).toEqual({ ok: false, reason: "finished" });
  });
});

describe("undo", () => {
  test("returns to the state before the last move", () => {
    const start = startGame(testSeed(7));
    const one = mustPlay(start, { type: "draw" });
    const two = mustPlay(one, { type: "draw" });

    const back = undo(two);
    expect(back?.state).toEqual(one.state);
    expect(back?.history).toEqual(one.history);
    expect(undo(back as SinglePlayerGame)?.state).toEqual(start.state);
  });

  test("undoes a move that turned a card face up", () => {
    const before = { ...almostWon(), state: position({ columns: ["5H|13S"], foundations: {} }) };
    const after = mustPlay(before, { type: "tableauToTableau", from: 0, to: 1, count: 1 });
    expect(after.state.tableau[0]?.faceUp).toEqual([{ suit: "hearts", rank: 5 }]);
    expect(undo(after)?.state).toEqual(before.state);
  });

  test("keeps the clock running: undo is not a new game", () => {
    const one = mustPlay(startGame(testSeed(7)), { type: "draw" }, 2_000);
    expect(undo(one)?.startedAt).toBe(2_000);
  });

  test("has nothing to undo at the start", () => {
    const start = startGame(testSeed(7));
    expect(canUndo(start)).toBe(false);
    expect(undo(start)).toBeNull();
    expect(canUndo(mustPlay(start, { type: "draw" }))).toBe(true);
  });

  test("cannot undo a win", () => {
    const won = mustPlay(almostWon(), { type: "tableauToFoundation", from: 0 });
    expect(canUndo(won)).toBe(false);
    expect(undo(won)).toBeNull();
  });
});

describe("elapsedMs", () => {
  test("is 0 before the first move, runs, then stops at the win", () => {
    const start = startGame(testSeed(7));
    expect(elapsedMs(start, 10_000)).toBe(0);
    const playing = almostWon();
    expect(elapsedMs(playing, 4_000)).toBe(3_000);
    const won = mustPlay(playing, { type: "tableauToFoundation", from: 0 }, 9_000);
    expect(elapsedMs(won, 99_000)).toBe(8_000);
  });
});

describe("undo across a whole game", () => {
  test("undoing every move of a long game returns to the deal", () => {
    const start = startGame(testSeed(11));
    let game = start;
    for (let i = 0; i < 300; i++) {
      const view = toVisibleState(game.state);
      const sources = view.tableau.flatMap((column, c) =>
        column.faceUp.map((_, index) => ({ pile: "tableau", column: c, index }) as const),
      );
      const move =
        [{ pile: "waste" } as const, ...sources]
          .map((source) => tapMove(view, source))
          .find((candidate) => candidate !== null && candidate.type !== "foundationToTableau") ??
        stockTapMove(view);
      if (move === null) break;
      game = mustPlay(game, move, i);
    }
    expect(game.history.length).toBeGreaterThan(50);
    while (canUndo(game)) game = undo(game) as SinglePlayerGame;
    expect(game.state).toEqual(start.state);
  });
});
