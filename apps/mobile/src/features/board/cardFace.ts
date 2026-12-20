import type { Card, Rank, Suit } from "@solitaire-clash/shared";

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

/** A stable React key for a face-up card, e.g. "h12" for the queen of hearts. */
export function cardId(card: Card): string {
  return `${SUIT_LETTERS[card.suit]}${card.rank}`;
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
