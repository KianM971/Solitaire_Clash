/** How many moves can be undone in a row. Far more than a real game has, but not endless. */
export const UNDO_LIMIT = 1000;

/** A game that can be undone. Works for the server's `GameState` and for the client's views. */
export interface GameHistory<State extends { readonly moveCount: number }> {
  readonly state: State;
  /** Earlier states, oldest first. */
  readonly past: readonly State[];
}

export function startHistory<State extends { readonly moveCount: number }>(
  state: State,
): GameHistory<State> {
  return { state, past: [] };
}

/** Adds the state after a move. */
export function addToHistory<State extends { readonly moveCount: number }>(
  history: GameHistory<State>,
  next: State,
): GameHistory<State> {
  return { state: next, past: [...history.past, history.state].slice(-UNDO_LIMIT) };
}

/**
 * Takes back the last move that is not undone yet, or returns null if there is none.
 *
 * `moveCount` goes up instead of back, because it is also the `seq` of the next move: a used
 * number must never mean a different move, or a late message could be mistaken for a new one.
 */
export function undoLast<State extends { readonly moveCount: number }>(
  history: GameHistory<State>,
): GameHistory<State> | null {
  const previous = history.past.at(-1);
  if (previous === undefined) return null;
  return {
    state: { ...previous, moveCount: history.state.moveCount + 1 },
    past: history.past.slice(0, -1),
  };
}
