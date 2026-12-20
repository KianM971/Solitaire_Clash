import { type Card, createDeck, type Suit } from "./cards.ts";
import { createRandom, type Seed, shuffle } from "./random.ts";

/**
 * Suit and color swaps that make a pool deal look different without changing how it plays.
 * The server picks one per match and uses it for every player in that match.
 */
export interface DealTransform {
  /** hearts <-> diamonds */
  readonly swapRedSuits: boolean;
  /** spades <-> clubs */
  readonly swapBlackSuits: boolean;
  /** red <-> black, applied last: hearts <-> spades and diamonds <-> clubs */
  readonly swapColors: boolean;
}

export const NO_TRANSFORM: DealTransform = {
  swapRedSuits: false,
  swapBlackSuits: false,
  swapColors: false,
};

/** All 8 transforms. The server picks one at random with a secure random source. */
export const DEAL_TRANSFORMS: readonly DealTransform[] = [false, true].flatMap((swapRedSuits) =>
  [false, true].flatMap((swapBlackSuits) =>
    [false, true].map((swapColors) => ({ swapRedSuits, swapBlackSuits, swapColors })),
  ),
);

const RED_SWAP: Record<Suit, Suit> = {
  clubs: "clubs",
  diamonds: "hearts",
  hearts: "diamonds",
  spades: "spades",
};
const BLACK_SWAP: Record<Suit, Suit> = {
  clubs: "spades",
  diamonds: "diamonds",
  hearts: "hearts",
  spades: "clubs",
};
const COLOR_SWAP: Record<Suit, Suit> = {
  clubs: "diamonds",
  diamonds: "clubs",
  hearts: "spades",
  spades: "hearts",
};

export function transformSuit(suit: Suit, transform: DealTransform): Suit {
  let result = suit;
  if (transform.swapRedSuits) result = RED_SWAP[result];
  if (transform.swapBlackSuits) result = BLACK_SWAP[result];
  if (transform.swapColors) result = COLOR_SWAP[result];
  return result;
}

/** The shuffled deck for a seed. The same seed and transform give the same deck everywhere. */
export function createDeal(seed: Seed, transform: DealTransform = NO_TRANSFORM): Card[] {
  return shuffle(createDeck(), createRandom(seed)).map((card) => ({
    suit: transformSuit(card.suit, transform),
    rank: card.rank,
  }));
}
