import {
  type Card,
  type ClientCard,
  isPending,
  type PredictedState,
  type Rank,
  SUITS,
  type Suit,
} from "@solitaire-clash/shared";
import { NO_VIEW_KEYS, type ViewKeys, viewKey } from "./cardFace";
import { type BoardLayout, cardRect, contains, stockRect, tableauCardY } from "./layout";

/** Where a card the player touches lives. `index` counts the column's face-up cards from 0. */
export type CardSource =
  | { readonly pile: "waste" }
  | { readonly pile: "tableau"; readonly column: number; readonly index: number }
  | { readonly pile: "foundation"; readonly suit: Suit };

/**
 * One card view on the board. Face-down cards have no identity, only a slot key. A pending card
 * looks face down until the server names it, but it is in play: it can be tapped and dragged.
 */
export interface Placement {
  readonly key: string;
  /** null for a face-down or pending card. */
  readonly card: Card | null;
  readonly pending: boolean;
  readonly x: number;
  readonly y: number;
  /** Stacking order. Cards in flight are raised above everything by the card view. */
  readonly z: number;
  /** Set when the player may tap or drag this card. */
  readonly source: CardSource | null;
  /** Keys of the cards that move with this one when dragged, itself first, joined by commas. */
  readonly group: string;
  /** Set for tableau cards: used to order the deal animation. */
  readonly tableau: { readonly column: number; readonly position: number } | null;
  /** On a foundation, where cards land with a small settle. */
  readonly home: boolean;
}

/**
 * How many cards of each pile are drawn. Cards further down are hidden by the ones on top. On a
 * foundation the top two may both still be in flight in fast play, so there is one more below them.
 */
const STOCK_VIEWS = 3;
const WASTE_VIEWS = 3;
const FOUNDATION_VIEWS = 3;

export function computePlacements(
  view: PredictedState,
  layout: BoardLayout,
  options: { readonly allFoundationCards?: boolean; readonly viewKeys?: ViewKeys } = {},
): Placement[] {
  const placements: Placement[] = [];
  const base = { pending: false, source: null, group: "", tableau: null, home: false };
  const keyOf = (card: ClientCard) => viewKey(card, options.viewKeys ?? NO_VIEW_KEYS);
  const face = (card: ClientCard) => ({
    key: keyOf(card),
    card: isPending(card) ? null : card,
    pending: isPending(card),
  });

  for (let i = 0; i < Math.min(view.stockCount, STOCK_VIEWS); i++) {
    placements.push({
      ...base,
      key: `stock-${i}`,
      card: null,
      x: layout.stockX,
      y: layout.topRowY,
      z: i,
    });
  }

  const shown = view.waste.slice(-WASTE_VIEWS);
  const fanned = view.settings.drawCount > 1;
  shown.forEach((card, i) => {
    const fromTop = shown.length - 1 - i;
    const isTop = fromTop === 0;
    placements.push({
      ...base,
      ...face(card),
      x: layout.wasteX - (fanned ? fromTop * layout.wasteFan : 0),
      y: layout.topRowY,
      z: view.waste.length - fromTop,
      source: isTop ? { pile: "waste" } : null,
      group: isTop ? keyOf(card) : "",
    });
  });

  for (const suit of SUITS) {
    const top = view.foundations[suit];
    const lowest = options.allFoundationCards ? 1 : Math.max(1, top - FOUNDATION_VIEWS + 1);
    for (let rank = lowest; rank <= top; rank++) {
      const card: Card = { suit, rank: rank as Rank };
      const isTop = rank === top;
      placements.push({
        ...base,
        ...face(card),
        x: layout.foundationX[suit],
        y: layout.topRowY,
        z: rank,
        home: true,
        source: isTop ? { pile: "foundation", suit } : null,
        group: isTop ? keyOf(card) : "",
      });
    }
  }

  view.tableau.forEach((column, columnIndex) => {
    const x = layout.columnX[columnIndex] ?? 0;
    const { faceDownCount } = column;
    const faceUpCount = column.faceUp.length;
    const y = (position: number) => tableauCardY(layout, faceDownCount, faceUpCount, position);
    for (let position = 0; position < faceDownCount; position++) {
      placements.push({
        ...base,
        key: `down-${columnIndex}-${position}`,
        card: null,
        x,
        y: y(position),
        z: 10 + position,
        tableau: { column: columnIndex, position },
      });
    }
    const ids = column.faceUp.map(keyOf);
    column.faceUp.forEach((card, index) => {
      const position = faceDownCount + index;
      placements.push({
        ...base,
        ...face(card),
        x,
        y: y(position),
        z: 10 + position,
        source: { pile: "tableau", column: columnIndex, index },
        group: ids.slice(index).join(","),
        tableau: { column: columnIndex, position },
      });
    });
  });

  return placements;
}

/** What a touch at this point of the board means, by where the cards belong and not where they fly. */
export function touchAt(
  placements: readonly Placement[],
  layout: BoardLayout,
  x: number,
  y: number,
): CardSource | "stock" | null {
  if (contains(stockRect(layout), x, y)) return "stock";
  const touched = placements
    .filter((p) => p.source !== null && contains(cardRect(layout, p.x, p.y), x, y))
    .sort((a, b) => a.z - b.z);
  return touched.at(-1)?.source ?? null;
}
