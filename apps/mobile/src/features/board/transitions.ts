import {
  type Card,
  type PredictedState,
  RANKS,
  SUITS,
  TABLEAU_COLUMNS,
} from "@solitaire-clash/shared";
import { NO_VIEW_KEYS, type ViewKeys, viewKey } from "./cardFace";
import type { BoardLayout } from "./layout";
import type { Placement } from "./placements";

/**
 * Decides how card views appear and leave between two visible states, so every change animates
 * from where the player last saw the card. Works on what the player sees, like the rest of the board.
 */

/**
 * Where a newly mounted card view starts, and whether it starts face down and turns over. A pending
 * card does not turn over here: its view does that by itself once the server names the card.
 */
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
  from: PredictedState | null,
  to: PredictedState,
  placements: readonly Placement[],
  layout: BoardLayout,
  viewKeys: ViewKeys = NO_VIEW_KEYS,
): Map<string, Entrance> {
  const entrances = new Map<string, Entrance>();
  const seen = from === null ? null : visibleKeys(from, viewKeys);
  const inWaste = new Set(to.waste.map((card) => viewKey(card, viewKeys)));
  const atStock = { fromX: layout.stockX, fromY: layout.topRowY };
  for (const placement of placements) {
    const entrance = entranceFor(from, seen, to, inWaste, placement, atStock);
    if (entrance !== null) entrances.set(placement.key, entrance);
  }
  return entrances;
}

function entranceFor(
  from: PredictedState | null,
  seen: ReadonlySet<string> | null,
  to: PredictedState,
  inWaste: ReadonlySet<string>,
  placement: Placement,
  atStock: { readonly fromX: number; readonly fromY: number },
): Entrance | null {
  if (from === null || seen === null) {
    if (placement.tableau === null) return null;
    const order = dealOrder(placement.tableau.column, placement.tableau.position);
    return { ...atStock, delay: order * DEAL_STEP_MS, flip: placement.card !== null };
  }
  const flip = placement.card !== null;
  if ((!flip && !placement.pending) || seen.has(placement.key)) return null;

  if (inWaste.has(placement.key)) {
    return to.stockCount < from.stockCount ? { ...atStock, delay: 0, flip } : null;
  }
  const column = placement.tableau?.column;
  if (column !== undefined) {
    const before = from.tableau[column]?.faceDownCount ?? 0;
    const after = to.tableau[column]?.faceDownCount ?? 0;
    if (after < before) {
      return { fromX: placement.x, fromY: placement.y, delay: REVEAL_DELAY_MS, flip };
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
  from: PredictedState,
  to: PredictedState,
  fromPlacements: readonly Placement[],
  layout: BoardLayout,
  viewKeys: ViewKeys = NO_VIEW_KEYS,
): Placement[] {
  const stillVisible = visibleKeys(to, viewKeys);
  const inWaste = new Set(from.waste.map((card) => viewKey(card, viewKeys)));
  const exits: Placement[] = [];
  const leave = (placement: Placement, x: number, y: number) =>
    exits.push({ ...placement, x, y, source: null, group: "" });

  if (to.stockCount > from.stockCount) {
    for (const placement of fromPlacements) {
      if (inWaste.has(placement.key) && !stillVisible.has(placement.key)) {
        leave(placement, layout.stockX, layout.topRowY);
      }
    }
  }
  from.tableau.forEach((column, index) => {
    const covered = (to.tableau[index]?.faceDownCount ?? 0) > column.faceDownCount;
    const card = column.faceUp[0];
    if (!covered || card === undefined) return;
    const key = viewKey(card, viewKeys);
    if (stillVisible.has(key)) return;
    const placement = fromPlacements.find((p) => p.key === key);
    if (placement !== undefined) leave(placement, placement.x, placement.y);
  });
  return exits;
}

/** Orders the win cascade: kings leave first, then queens, and so on. */
export function celebrationOrder(card: Card): number {
  return (RANKS.length - card.rank) * SUITS.length + SUITS.indexOf(card.suit);
}

function visibleKeys(view: PredictedState, viewKeys: ViewKeys): Set<string> {
  const keys = new Set<string>();
  for (const card of view.waste) keys.add(viewKey(card, viewKeys));
  for (const column of view.tableau) {
    for (const card of column.faceUp) keys.add(viewKey(card, viewKeys));
  }
  for (const suit of SUITS) {
    for (let rank = 1; rank <= view.foundations[suit]; rank++) {
      keys.add(viewKey({ suit, rank: rank as Card["rank"] }, viewKeys));
    }
  }
  return keys;
}
