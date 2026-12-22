/**
 * Auto-complete in a server match. Unlike in a solo game, the stock's cards are unknown here, so
 * there is no plan ahead: one move at a time, waiting for the server to name a drawn card. Every
 * move goes through the match client like the player's own, and the server checks each one.
 */
import { isPending, type Move, type PredictedState } from "@solitaire-clash/shared";
import { mayAutoComplete, nextAutoCompleteMove } from "../single-player/autoComplete.ts";
import type { OptimisticState } from "./optimistic.ts";

/**
 * Whether auto-complete is sure to clear the deal. With nothing face down and Draw-1 it always is:
 * the lowest card still missing is on top of a column or comes by in the stock. With Draw-3 the
 * order of the stock can block it, and we cannot see that, so only with an empty stock and waste.
 */
export function canAutoComplete(view: PredictedState): boolean {
  return (
    mayAutoComplete(view) &&
    (view.settings.drawCount === 1 || view.stockCount + view.waste.length === 0)
  );
}

/** The next move, "wait" for an answer from the server, or null if there is nothing to do. */
export function autoCompleteStep({
  history,
  buffered,
  pendingUndo,
}: OptimisticState): Move | "wait" | null {
  const view = history.state;
  if (!canAutoComplete(view)) return null;
  if (buffered.length > 0 || pendingUndo !== null) return "wait";
  // Going on without a card that is not named yet could skip one that fits, and cost a whole pass.
  const shown = [view.waste, ...view.tableau.map((column) => column.faceUp)];
  if (shown.some((cards) => cards.some(isPending))) return "wait";
  return nextAutoCompleteMove(view);
}
