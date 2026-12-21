import {
  type Card,
  type ClientCard,
  isPending,
  type Rank,
  type Suit,
} from "@solitaire-clash/shared";

const RANK_LABELS: Record<Rank, string> = {
  1: "A",
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
};

// U+FE0E asks for the text glyph. Without it iOS may draw hearts and diamonds as emoji.
const SUIT_SYMBOLS: Record<Suit, string> = {
  clubs: "\u2663\uFE0E",
  diamonds: "\u2666\uFE0E",
  hearts: "\u2665\uFE0E",
  spades: "\u2660\uFE0E",
};

const SUIT_LETTERS: Record<Suit, string> = { clubs: "c", diamonds: "d", hearts: "h", spades: "s" };

/** Names a card, e.g. "h12" for the queen of hearts. */
export function cardId(card: Card): string {
  return `${SUIT_LETTERS[card.suit]}${card.rank}`;
}

/**
 * View keys of cards that were first shown before the server named them, by `cardId`. Such a card
 * keeps the key it had while pending, so the same view goes on moving and just turns over.
 */
export type ViewKeys = Readonly<Record<string, string>>;

export const NO_VIEW_KEYS: ViewKeys = {};

/** The React key of a card's view. It stays the same for as long as the card is visible. */
export function viewKey(card: ClientCard, viewKeys: ViewKeys = NO_VIEW_KEYS): string {
  if (isPending(card)) return `pending-${card.pendingSeq}-${card.index}`;
  const id = cardId(card);
  return viewKeys[id] ?? id;
}

export function rankLabel(rank: Rank): string {
  return RANK_LABELS[rank];
}

export function suitSymbol(suit: Suit): string {
  return SUIT_SYMBOLS[suit];
}

/** Text for screen readers, e.g. "Queen of hearts". */
export function cardName(card: Card): string {
  const names: Partial<Record<Rank, string>> = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King" };
  return `${names[card.rank] ?? String(card.rank)} of ${card.suit}`;
}
