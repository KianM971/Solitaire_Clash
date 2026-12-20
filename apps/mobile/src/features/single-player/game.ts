import {
  applyMove,
  type Card,
  createDeal,
  createGame,
  DEFAULT_SETTINGS,
  type GameSettings,
  type GameState,
  isCleared,
  type Move,
  type MoveRejection,
  type Seed,
} from "@solitaire-clash/shared";

/**
 * An offline single-player game. This is the only place on the client that holds a full GameState
 * (CLAUDE.md §2.4 allows it offline only). The board never sees it: it gets `toVisibleState`.
 */
export interface SinglePlayerGame {
  readonly seed: Seed;
  readonly state: GameState;
  /** Earlier states, oldest first, for undo. Client-side history, not a game rule. */
  readonly history: readonly GameState[];
  /** When the first move was played, in ms. The clock starts then. */
  readonly startedAt: number | null;
  /** When the deal was cleared, in ms. */
  readonly finishedAt: number | null;
}

export type PlayResult =
  | { readonly ok: true; readonly game: SinglePlayerGame; readonly revealed: readonly Card[] }
  | { readonly ok: false; readonly reason: MoveRejection | "finished" };

export function startGame(seed: Seed, settings: GameSettings = DEFAULT_SETTINGS): SinglePlayerGame {
  return {
    seed,
    state: createGame(createDeal(seed), settings),
    history: [],
    startedAt: null,
    finishedAt: null,
  };
}

/** Plays a move through the shared engine. `now` is the time in ms. */
export function playMove(game: SinglePlayerGame, move: Move, now: number): PlayResult {
  if (game.finishedAt !== null) return { ok: false, reason: "finished" };
  const result = applyMove(game.state, move);
  if (!result.ok) return result;
  return {
    ok: true,
    revealed: result.revealed,
    game: {
      ...game,
      state: result.state,
      history: [...game.history, game.state],
      startedAt: game.startedAt ?? now,
      finishedAt: isCleared(result.state) ? now : null,
    },
  };
}

export function canUndo(game: SinglePlayerGame): boolean {
  return game.history.length > 0 && game.finishedAt === null;
}

/** Goes back one move. A cleared deal is final, so there is no undo after the win. */
export function undo(game: SinglePlayerGame): SinglePlayerGame | null {
  const previous = game.history.at(-1);
  if (previous === undefined || game.finishedAt !== null) return null;
  return { ...game, state: previous, history: game.history.slice(0, -1) };
}

export function isWon(game: SinglePlayerGame): boolean {
  return game.finishedAt !== null;
}

/** Time on the clock in ms: 0 before the first move, frozen once the deal is cleared. */
export function elapsedMs(game: SinglePlayerGame, now: number): number {
  if (game.startedAt === null) return 0;
  return (game.finishedAt ?? now) - game.startedAt;
}
