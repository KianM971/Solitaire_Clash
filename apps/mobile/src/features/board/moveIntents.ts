import {
  type Move,
  type PredictedState,
  SUITS,
  TABLEAU_COLUMNS,
  validateMove,
} from "@solitaire-clash/shared";
import { type BoardLayout, foundationRect, overlapArea, type Rect, tableauCardY } from "./layout";
import type { CardSource } from "./placements";

/**
 * Turns touches into Move intents. Nothing here knows the rules: it only names the move a touch
 * means and asks the shared engine (`validateMove`) whether it is legal.
 *
 * A touch gives a list of moves, best first. Usually that is the one legal move, or none. If the
 * engine cannot tell yet because a card is pending, it is every move the touch could still mean:
 * whoever plays them takes the first legal one once the card is known.
 */

/** Any foundation slot accepts a drop: the engine puts the card on its own suit's foundation. */
export type DropTarget =
  { readonly pile: "foundation" } | { readonly pile: "tableau"; readonly column: number };

/** The move that takes the card at `source` to `target`, or null if no such move exists. */
export function moveBetween(
  view: PredictedState,
  source: CardSource,
  target: DropTarget,
): Move | null {
  switch (source.pile) {
    case "waste":
      return target.pile === "foundation"
        ? { type: "wasteToFoundation" }
        : { type: "wasteToTableau", to: target.column };
    case "foundation":
      return target.pile === "tableau"
        ? { type: "foundationToTableau", suit: source.suit, to: target.column }
        : null;
    case "tableau": {
      const count = (view.tableau[source.column]?.faceUp.length ?? 0) - source.index;
      if (count < 1) return null;
      if (target.pile === "foundation") {
        return count === 1 ? { type: "tableauToFoundation", from: source.column } : null;
      }
      if (target.column === source.column) return null;
      return { type: "tableauToTableau", from: source.column, to: target.column, count };
    }
  }
}

/** The first legal move, or all that wait for a pending card if none is known to be legal. */
function playable(view: PredictedState, candidates: readonly (Move | null)[]): readonly Move[] {
  const pending: Move[] = [];
  for (const move of candidates) {
    if (move === null) continue;
    const verdict = validateMove(view, move);
    if (verdict === null) return [move];
    if (verdict === "pending") pending.push(move);
  }
  return pending;
}

/**
 * The move a tap on a card makes: onto a foundation if possible, otherwise onto a tableau column.
 * Columns with cards win over empty ones, then the nearest column to the right, wrapping around.
 * From the waste or a foundation that is the leftmost column that fits.
 * Moving a whole column into another empty column changes nothing, so a tap never does that.
 */
export function tapMoves(view: PredictedState, source: CardSource): readonly Move[] {
  const start = source.pile === "tableau" ? source.column + 1 : 0;
  const columns = Array.from({ length: TABLEAU_COLUMNS }, (_, i) => (start + i) % TABLEAU_COLUMNS);
  const isEmpty = (column: number) => (view.tableau[column]?.faceUp.length ?? 0) === 0;
  const ordered = [...columns.filter((c) => !isEmpty(c)), ...columns.filter(isEmpty)];
  const wholeColumn =
    source.pile === "tableau" &&
    source.index === 0 &&
    (view.tableau[source.column]?.faceDownCount ?? 0) === 0;

  return playable(view, [
    moveBetween(view, source, { pile: "foundation" }),
    ...ordered
      .filter((column) => !(wholeColumn && isEmpty(column)))
      .map((column) => moveBetween(view, source, { pile: "tableau", column })),
  ]);
}

const DOUBLE_TAP_MS = 350;

/**
 * True if a tap at `now` is the second half of a double tap on a card that a tap already moved at
 * `movedAt`. Without this check it would send the card straight back, for example off a foundation.
 */
export function isDoubleTap(movedAt: number | null, now: number): boolean {
  return movedAt !== null && now - movedAt < DOUBLE_TAP_MS;
}

/** A tap on the stock draws, or turns the waste over once the stock is empty. */
export function stockTapMoves(view: PredictedState): readonly Move[] {
  return playable(view, [{ type: "draw" }, { type: "recycle" }]);
}

/**
 * Drop targets under a dragged card, best first: the more of the dragged card overlaps a target,
 * the better. A column's target area is its top card, stretched down so drops below it count too.
 */
export function dropTargetsAt(
  layout: BoardLayout,
  view: PredictedState,
  dragged: Rect,
): DropTarget[] {
  const scored: { target: DropTarget; score: number }[] = [];
  const foundationScore = Math.max(
    ...SUITS.map((suit) => overlapArea(dragged, foundationRect(layout, suit))),
  );
  if (foundationScore > 0) scored.push({ target: { pile: "foundation" }, score: foundationScore });

  view.tableau.forEach((column, index) => {
    const count = column.faceDownCount + column.faceUp.length;
    const topY = tableauCardY(
      layout,
      column.faceDownCount,
      column.faceUp.length,
      Math.max(count - 1, 0),
    );
    const area: Rect = {
      x: layout.columnX[index] ?? 0,
      y: topY,
      width: layout.cardWidth,
      height: layout.cardHeight * 2,
    };
    const score = overlapArea(dragged, area);
    if (score > 0) scored.push({ target: { pile: "tableau", column: index }, score });
  });

  return scored.sort((a, b) => b.score - a.score).map((entry) => entry.target);
}

/** The first legal move among the drop targets. Empty: send the cards back. */
export function dropMoves(
  view: PredictedState,
  source: CardSource,
  targets: readonly DropTarget[],
): readonly Move[] {
  return playable(
    view,
    targets.map((target) => moveBetween(view, source, target)),
  );
}
