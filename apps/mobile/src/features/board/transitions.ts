import {
  type Card,
  RANKS,
  SUITS,
  TABLEAU_COLUMNS,
  type VisibleState,
} from "@solitaire-clash/shared";
import { cardId } from "./cardFace";
import type { BoardLayout } from "./layout";
import type { Placement } from "./placements";

/**
 * Decides how card views appear and leave between two visible states, so every change animates
 * from where the player last saw the card. Works on VisibleState alone, like the rest of the board.
 */

/** Where a newly mounted card view starts, and whether it starts face down and turns over. */
export interface Entrance {
  readonly fromX: number;
  readonly fromY: number;
  readonly delay: number;
  readonly flip: boolean;
}

export const DEAL_STEP_MS = 26;
const REVEAL_DELAY_MS = 70;

/** The order cards are dealt in: row by row, left to right, as at a real table. */
export function dealOrder(column: number, position: number): number {
  let order = 0;
  for (let row = 0; row < position; row++) order += TABLEAU_COLUMNS - row;
  return order + column - position;
}

/** Entrances for the card views that are new in `to`, by placement key. */
export function computeEntrances(
  from: VisibleState | null,
  to: VisibleState,
  placements: readonly Placement[],
  layout: BoardLayout,
): Map<string, Entrance> {
  const entrances = new Map<string, Entrance>();
  const seen = from === null ? null : visibleCardIds(from);
  const atStock = { fromX: layout.stockX, fromY: layout.topRowY };
  for (const placement of placements) {
    const entrance = entranceFor(from, seen, to, placement, atStock);
    if (entrance !== null) entrances.set(placement.key, entrance);
  }
  return entrances;
}

function entranceFor(
  from: VisibleState | null,
  seen: ReadonlySet<string> | null,
  to: VisibleState,
  placement: Placement,
  atStock: { readonly fromX: number; readonly fromY: number },
): Entrance | null {
  if (from === null || seen === null) {
    if (placement.tableau === null) return null;
    const order = dealOrder(placement.tableau.column, placement.tableau.position);
    return { ...atStock, delay: order * DEAL_STEP_MS, flip: placement.card !== null };
  }
  const { card } = placement;
  if (card === null || seen.has(placement.key)) return null;

  if (to.waste.some((c) => cardId(c) === placement.key)) {
    return to.stockCount < from.stockCount ? { ...atStock, delay: 0, flip: true } : null;
  }
  const column = placement.tableau?.column;
  if (column !== undefined) {
    const before = from.tableau[column]?.faceDownCount ?? 0;
    const after = to.tableau[column]?.faceDownCount ?? 0;
    if (after < before) {
      return { fromX: placement.x, fromY: placement.y, delay: REVEAL_DELAY_MS, flip: true };
    }
  }
  return null;
}

/**
 * Face-up cards that turn face down again: waste cards going back to the stock (recycle, or an
 * undone draw) and a revealed tableau card being covered again (an undone move). Each comes back
 * as a placement at the spot it leaves for; the board shows it face down until it is removed.
 */
export function computeExits(
  from: VisibleState,
  to: VisibleState,
  fromPlacements: readonly Placement[],
  layout: BoardLayout,
): Placement[] {
  const stillVisible = visibleCardIds(to);
  const exits: Placement[] = [];
  const leave = (placement: Placement, x: number, y: number) =>
    exits.push({ ...placement, x, y, source: null, group: "" });

  if (to.stockCount > from.stockCount) {
    for (const placement of fromPlacements) {
      if (isWasteCard(from, placement) && !stillVisible.has(placement.key)) {
        leave(placement, layout.stockX, layout.topRowY);
      }
    }
  }
  from.tableau.forEach((column, index) => {
    const covered = (to.tableau[index]?.faceDownCount ?? 0) > column.faceDownCount;
    const card = column.faceUp[0];
    if (!covered || card === undefined || stillVisible.has(cardId(card))) return;
    const placement = fromPlacements.find((p) => p.key === cardId(card));
    if (placement !== undefined) leave(placement, placement.x, placement.y);
  });
  return exits;
}

/** Orders the win cascade: kings leave first, then queens, and so on. */
export function celebrationOrder(card: Card): number {
  return (RANKS.length - card.rank) * SUITS.length + SUITS.indexOf(card.suit);
}

function isWasteCard(view: VisibleState, placement: Placement): boolean {
  return placement.card !== null && view.waste.some((card) => cardId(card) === placement.key);
}

function visibleCardIds(view: VisibleState): Set<string> {
  const ids = new Set<string>();
  for (const card of view.waste) ids.add(cardId(card));
  for (const column of view.tableau) for (const card of column.faceUp) ids.add(cardId(card));
  for (const suit of SUITS) {
    for (let rank = 1; rank <= view.foundations[suit]; rank++) {
      ids.add(cardId({ suit, rank: rank as Card["rank"] }));
    }
  }
  return ids;
}
