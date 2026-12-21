import {
  type Move,
  SUITS,
  TABLEAU_COLUMNS,
  type VisibleState,
  validateMove,
} from "@solitaire-clash/shared";
import { type BoardLayout, foundationRect, overlapArea, type Rect, tableauCardY } from "./layout";
import type { CardSource } from "./placements";

/**
 * Turns touches into Move intents. Nothing here knows the rules: it only names the move a touch
 * means and asks the shared engine (`validateMove`) whether it is legal.
 */

/** Any foundation slot accepts a drop: the engine puts the card on its own suit's foundation. */
export type DropTarget =
  { readonly pile: "foundation" } | { readonly pile: "tableau"; readonly column: number };

/** The move that takes the card at `source` to `target`, or null if no such move exists. */
export function moveBetween(
  view: VisibleState,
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

export function isLegal(view: VisibleState, move: Move): boolean {
  return validateMove(view, move) === null;
}

/**
 * The move a tap on a card makes: onto a foundation if possible, otherwise onto a tableau column.
 * Columns with cards win over empty ones, then the nearest column to the right, wrapping around.
 * From the waste or a foundation that is the leftmost column that fits.
 * Moving a whole column into another empty column changes nothing, so a tap never does that.
 */
export function tapMove(view: VisibleState, source: CardSource): Move | null {
  const toFoundation = moveBetween(view, source, { pile: "foundation" });
  if (toFoundation !== null && isLegal(view, toFoundation)) return toFoundation;

  const start = source.pile === "tableau" ? source.column + 1 : 0;
  const columns = Array.from({ length: TABLEAU_COLUMNS }, (_, i) => (start + i) % TABLEAU_COLUMNS);
  const isEmpty = (column: number) => (view.tableau[column]?.faceUp.length ?? 0) === 0;
  const ordered = [...columns.filter((c) => !isEmpty(c)), ...columns.filter(isEmpty)];
  const wholeColumn =
    source.pile === "tableau" &&
    source.index === 0 &&
    (view.tableau[source.column]?.faceDownCount ?? 0) === 0;

  for (const column of ordered) {
    if (wholeColumn && isEmpty(column)) continue;
    const move = moveBetween(view, source, { pile: "tableau", column });
    if (move !== null && isLegal(view, move)) return move;
  }
  return null;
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
export function stockTapMove(view: VisibleState): Move | null {
  const draw: Move = { type: "draw" };
  if (isLegal(view, draw)) return draw;
  const recycle: Move = { type: "recycle" };
  return isLegal(view, recycle) ? recycle : null;
}

/**
 * Drop targets under a dragged card, best first: the more of the dragged card overlaps a target,
 * the better. A column's target area is its top card, stretched down so drops below it count too.
 */
export function dropTargetsAt(
  layout: BoardLayout,
  view: VisibleState,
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

/** The first legal move among the drop targets, or null to send the cards back. */
export function dropMove(
  view: VisibleState,
  source: CardSource,
  targets: readonly DropTarget[],
): Move | null {
  for (const target of targets) {
    const move = moveBetween(view, source, target);
    if (move !== null && isLegal(view, move)) return move;
  }
  return null;
}
