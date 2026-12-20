export const SUITS = ["clubs", "diamonds", "hearts", "spades"] as const;
export type Suit = (typeof SUITS)[number];

/** 1 is the ace, 11 the jack, 12 the queen, 13 the king. */
export const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const;
export type Rank = (typeof RANKS)[number];

export interface Card {
  readonly suit: Suit;
  readonly rank: Rank;
}

export const KING = 13;
export const DECK_SIZE = 52;

export function isRed(suit: Suit): boolean {
  return suit === "hearts" || suit === "diamonds";
}

/** The 52 cards in a fixed order. Changing this order changes every deal. */
export function createDeck(): Card[] {
  return SUITS.flatMap((suit) => RANKS.map((rank) => ({ suit, rank })));
}
