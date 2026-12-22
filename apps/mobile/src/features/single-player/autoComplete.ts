import {
  applyMove,
  type GameState,
  isCleared,
  type Move,
  type PredictedState,
  TABLEAU_COLUMNS,
  type VisibleState,
  validateMove,
} from "@solitaire-clash/shared";

/**
 * Auto-complete built only from shared engine calls. The engine has no helper for this yet, so the
 * client composes one; see the contract change request in the PR description.
 */

const CANDIDATES: readonly Move[] = [
  { type: "wasteToFoundation" },
  ...Array.from(
    { length: TABLEAU_COLUMNS },
    (_, from): Move => ({ type: "tableauToFoundation", from }),
  ),
  { type: "draw" },
  { type: "recycle" },
];

/** Worth offering once nothing is face down in the tableau and the deal is not cleared yet. */
export function mayAutoComplete(view: VisibleState | PredictedState): boolean {
  return !isCleared(view) && view.tableau.every((column) => column.faceDownCount === 0);
}

/** The next auto-complete move: a card to a foundation if any fits, else draw, else recycle. */
export function nextAutoCompleteMove(
  state: GameState | VisibleState | PredictedState,
): Move | null {
  return CANDIDATES.find((move) => validateMove(state, move) === null) ?? null;
}

/**
 * Plays auto-complete to the end on a copy of the game and returns the moves, or null if it would
 * get stuck. With Draw-3 the stock order can block it, so it is only offered when it works.
 */
export function planAutoComplete(state: GameState, maxMoves = 2000): Move[] | null {
  const moves: Move[] = [];
  let current = state;
  let sinceProgress = 0;
  while (!isCleared(current)) {
    const move = nextAutoCompleteMove(current);
    if (move === null || moves.length >= maxMoves) return null;
    const result = applyMove(current, move);
    if (!result.ok) return null;
    const progressed = move.type === "wasteToFoundation" || move.type === "tableauToFoundation";
    sinceProgress = progressed ? 0 : sinceProgress + 1;
    // A full pass through stock and waste without a foundation move means it is stuck.
    if (sinceProgress > current.stock.length + current.waste.length + 1) return null;
    moves.push(move);
    current = result.state;
  }
  return moves;
}
