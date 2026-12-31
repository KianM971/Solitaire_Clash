import { SUITS, type Suit, TABLEAU_COLUMNS } from "@solitaire-clash/shared";

/**
 * Board geometry in points, relative to the board's own top-left corner.
 *
 * Top row, left to right: the four foundations, a gap, the waste, then the stock at the far right,
 * so a right thumb reaches the stock. The tableau fills the rest of the board.
 */
export interface BoardLayout {
  readonly width: number;
  readonly height: number;
  readonly cardWidth: number;
  readonly cardHeight: number;
  /** Left edge of each tableau column. */
  readonly columnX: readonly number[];
  readonly topRowY: number;
  readonly tableauY: number;
  /** Lowest point a tableau card's bottom edge should reach before columns are squeezed. */
  readonly tableauBottom: number;
  readonly foundationX: Readonly<Record<Suit, number>>;
  readonly wasteX: number;
  readonly stockX: number;
  /** How far the top waste cards fan out to the left when more than one card is drawn. */
  readonly wasteFan: number;
  readonly faceDownOffset: number;
  readonly faceUpOffset: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const MARGIN = 4;
const GAP = 3;
/** Height of a card for a width of 1. The pictures in assets/cosmetics have the same shape. */
const CARD_RATIO = 1.42;

export function computeLayout(width: number, height: number): BoardLayout {
  const byWidth = (width - 2 * MARGIN - (TABLEAU_COLUMNS - 1) * GAP) / TABLEAU_COLUMNS;
  // On wide screens (iPad) the height limits the card size instead.
  const byHeight = height / 6 / CARD_RATIO;
  const cardWidth = Math.max(1, Math.floor(Math.min(byWidth, byHeight)));
  const cardHeight = Math.round(cardWidth * CARD_RATIO);
  const rowWidth = TABLEAU_COLUMNS * cardWidth + (TABLEAU_COLUMNS - 1) * GAP;
  const left = Math.round((width - rowWidth) / 2);
  const columnX = Array.from({ length: TABLEAU_COLUMNS }, (_, i) => left + i * (cardWidth + GAP));
  const topRowY = MARGIN;
  const at = (column: number) => columnX[column] ?? left;

  return {
    width,
    height,
    cardWidth,
    cardHeight,
    columnX,
    topRowY,
    tableauY: topRowY + cardHeight + Math.round(cardHeight * 0.2),
    tableauBottom: height - MARGIN,
    foundationX: Object.fromEntries(SUITS.map((suit, i) => [suit, at(i)])) as Record<Suit, number>,
    wasteX: at(TABLEAU_COLUMNS - 2),
    stockX: at(TABLEAU_COLUMNS - 1),
    wasteFan: Math.round(cardWidth * 0.32),
    faceDownOffset: Math.round(cardHeight * 0.12),
    faceUpOffset: Math.round(cardHeight * 0.28),
  };
}

/**
 * The vertical step between cards in one column. Tall columns are squeezed so the top card stays
 * on the board, face-down cards first, but never below a readable minimum.
 */
export function columnSpacing(
  layout: BoardLayout,
  faceDownCount: number,
  faceUpCount: number,
): { readonly faceDown: number; readonly faceUp: number } {
  const available = layout.tableauBottom - layout.tableauY - layout.cardHeight;
  const upSteps = Math.max(faceUpCount - 1, 0);
  const minDown = Math.round(layout.cardHeight * 0.06);
  const minUp = Math.round(layout.cardHeight * 0.17);

  let faceDown = layout.faceDownOffset;
  let faceUp = layout.faceUpOffset;
  const needed = () => faceDownCount * faceDown + upSteps * faceUp;
  if (needed() > available && faceDownCount > 0) {
    faceDown = Math.max(minDown, (available - upSteps * faceUp) / faceDownCount);
  }
  if (needed() > available && upSteps > 0) {
    faceUp = Math.max(minUp, (available - faceDownCount * faceDown) / upSteps);
  }
  return { faceDown, faceUp };
}

/** The top edge of the card at `position` (0 is the bottom card) in a tableau column. */
export function tableauCardY(
  layout: BoardLayout,
  faceDownCount: number,
  faceUpCount: number,
  position: number,
): number {
  const spacing = columnSpacing(layout, faceDownCount, faceUpCount);
  const down = Math.min(position, faceDownCount);
  const up = Math.max(position - faceDownCount, 0);
  return layout.tableauY + down * spacing.faceDown + up * spacing.faceUp;
}

/** How round the corners of a card and of an empty pile are. */
export function cardRadius(width: number): number {
  return width * 0.09;
}

export function foundationRect(layout: BoardLayout, suit: Suit): Rect {
  return cardRect(layout, layout.foundationX[suit], layout.topRowY);
}

export function stockRect(layout: BoardLayout): Rect {
  return cardRect(layout, layout.stockX, layout.topRowY);
}

export function wasteRect(layout: BoardLayout): Rect {
  return cardRect(layout, layout.wasteX, layout.topRowY);
}

export function columnSlotRect(layout: BoardLayout, column: number): Rect {
  return cardRect(layout, layout.columnX[column] ?? 0, layout.tableauY);
}

export function cardRect(layout: BoardLayout, x: number, y: number): Rect {
  return { x, y, width: layout.cardWidth, height: layout.cardHeight };
}

export function contains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

export function overlapArea(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}
