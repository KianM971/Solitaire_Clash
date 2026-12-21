/** Test helpers only, never imported by app code. They deal locally, which only tests and the fake server may do. */
import {
  applyMove,
  createDeal,
  createGame,
  type GameState,
  isCleared,
  legalMoves,
  type Move,
  revealCount,
  type Seed,
  toVisibleState,
  type VisibleState,
} from "@solitaire-clash/shared";
import { chooseBotMove } from "../net/fake/bot.ts";

export function seedNumber(number: number): Seed {
  return number.toString(16).padStart(64, "0");
}

export interface TestDeal {
  readonly seed: Seed;
  readonly game: GameState;
  readonly view: VisibleState;
  /** A legal first move that reveals nothing. */
  readonly quietMove: Move;
}

/** The first seed whose deal has a legal opening move that reveals nothing. */
export function dealWithQuietMove(): TestDeal {
  for (let number = 1; number < 1000; number++) {
    const seed = seedNumber(number);
    const game = createGame(createDeal(seed));
    const view = toVisibleState(game);
    const quietMove = legalMoves(view).find(
      (move) => move.type !== "draw" && revealCount(view, move) === 0,
    );
    if (quietMove !== undefined) return { seed, game, view, quietMove };
  }
  throw new Error("No deal with a quiet opening move");
}

/** The first seed the fake server's bot clears, and its moves. */
export function clearingGame(): {
  readonly seed: Seed;
  readonly game: GameState;
  readonly moves: readonly Move[];
} {
  for (let number = 1; number < 1000; number++) {
    const seed = seedNumber(number);
    const game = createGame(createDeal(seed));
    let state = game;
    const memory = { idleRecycles: 0 };
    const moves: Move[] = [];
    while (!isCleared(state) && moves.length < 500) {
      const move = chooseBotMove(toVisibleState(state), memory);
      if (move === null) break;
      const result = applyMove(state, move);
      if (!result.ok) break;
      moves.push(move);
      state = result.state;
    }
    if (isCleared(state)) return { seed, game, moves };
  }
  throw new Error("The bot clears no deal");
}
