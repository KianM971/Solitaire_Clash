import type { Suit, TierId } from "@solitaire-clash/shared";

/** Placeholder art for the ranks, in the dark casino style. Only this folder uses these colors. */
const lacquer = "#0B0B0D";
const felt = "#0E3B2E";
const burgundy = "#5A1420";
const brass = "#C9A24B";
const ivory = "#F3EBD8";

export const celebrationColor = brass;

export interface TierArt {
  readonly suit: Suit;
  readonly fill: string;
  /** The suit, and the edge if it has no color of its own. */
  readonly ink: string;
  readonly edge?: string;
}

/** No two are alike in suit and fill together. The name always stands beside the badge. */
export const TIER_ART: Readonly<Record<TierId, TierArt>> = {
  tier1: { suit: "clubs", fill: lacquer, ink: brass },
  tier2: { suit: "hearts", fill: lacquer, ink: ivory },
  tier3: { suit: "spades", fill: felt, ink: brass },
  tier4: { suit: "clubs", fill: felt, ink: ivory },
  tier5: { suit: "diamonds", fill: burgundy, ink: ivory },
  tier6: { suit: "hearts", fill: burgundy, ink: brass },
  tier7: { suit: "spades", fill: brass, ink: lacquer, edge: ivory },
};
