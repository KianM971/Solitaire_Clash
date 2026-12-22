export type TierId = "tier1" | "tier2" | "tier3" | "tier4" | "tier5" | "tier6" | "tier7";

/** A named range of ratings. */
export interface Tier {
  readonly id: TierId;
  readonly name: string;
  /** The lowest rating in this tier. The first tier has no lower limit. */
  readonly minRating: number | null;
}

/** From lowest to highest. The names and limits are only here. */
export const TIERS = [
  { id: "tier1", name: "Bronze", minRating: null },
  { id: "tier2", name: "Silver", minRating: 1200 },
  { id: "tier3", name: "Gold", minRating: 1400 },
  { id: "tier4", name: "Platinum", minRating: 1600 },
  { id: "tier5", name: "Diamond", minRating: 1800 },
  { id: "tier6", name: "Master", minRating: 2000 },
  { id: "tier7", name: "Grandmaster", minRating: 2200 },
] as const satisfies readonly Tier[];

/**
 * The tier of a rating. Ratings have decimals but are shown as whole numbers, so this rounds first:
 * a player who sees 1200 is in Silver. Players in placement have no rating and so no tier.
 */
export function tierFor(rating: number): Tier {
  const shown = Math.round(rating);
  return TIERS.findLast(({ minRating }) => minRating !== null && shown >= minRating) ?? TIERS[0];
}
