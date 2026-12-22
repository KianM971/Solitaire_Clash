import { type MatchEndMessage, TIERS, type Tier, tierFor } from "@solitaire-clash/shared";

/** CLAUDE.md §8. The contract sends only how many are left. */
export const PLACEMENT_MATCHES = 5;

/** What a rated match did to the player's rank. Ratings are whole numbers here, as they are shown. */
export type RatingChange =
  | { readonly kind: "placement"; readonly played: number; readonly left: number }
  /** The last placement match gave the player their first rating. */
  | { readonly kind: "placed"; readonly tier: Tier; readonly after: number }
  | {
      readonly kind: "up" | "down" | "same";
      readonly tier: Tier;
      readonly before: number;
      readonly after: number;
    };

/** Null in unrated matches. */
export function ratingChange(rating: MatchEndMessage["rating"]): RatingChange | null {
  if (rating === null) return null;
  const { before, after, placementMatchesLeft: left } = rating;
  if (after === null) {
    return { kind: "placement", played: Math.max(0, PLACEMENT_MATCHES - left), left };
  }
  const tier = tierFor(after);
  if (before === null) return { kind: "placed", tier, after: Math.round(after) };
  const steps = tierIndex(tier) - tierIndex(tierFor(before));
  return {
    kind: steps > 0 ? "up" : steps < 0 ? "down" : "same",
    tier,
    before: Math.round(before),
    after: Math.round(after),
  };
}

const tierIndex = (tier: Tier) => TIERS.findIndex(({ id }) => id === tier.id);

export interface RatingChangeText {
  readonly title: string;
  readonly detail: string;
  /** The detail for screen readers, without arrows and signs. */
  readonly spokenDetail: string;
}

export function ratingChangeText(change: RatingChange): RatingChangeText {
  switch (change.kind) {
    case "placement": {
      const matches = change.left === 1 ? "match" : "matches";
      const detail = `${change.left} more ranked ${matches} to get your rank`;
      return {
        title: `Placement ${change.played} of ${PLACEMENT_MATCHES}`,
        detail,
        spokenDetail: detail,
      };
    }
    case "placed": {
      const detail = `Placement done. Rating ${change.after}`;
      return { title: `Your rank: ${change.tier.name}`, detail, spokenDetail: detail };
    }
    default: {
      const { kind, tier, before, after } = change;
      const difference = after - before;
      const sign = difference > 0 ? "+" : difference < 0 ? "\u2212" : "\u00B1";
      const spoken =
        difference === 0
          ? `Rating ${after}, no change`
          : `Rating ${before} to ${after}, ${difference > 0 ? "up" : "down"} ${Math.abs(difference)}`;
      return {
        title:
          kind === "up"
            ? `Promoted to ${tier.name}`
            : kind === "down"
              ? `Now in ${tier.name}`
              : tier.name,
        detail: `Rating ${before} \u2192 ${after} (${sign}${Math.abs(difference)})`,
        spokenDetail: spoken,
      };
    }
  }
}

/** The ratings of a tier in words: "below 1200", "1200 to 1399" or "2200 and above". */
export function tierRange(tier: Tier): string {
  const next: Tier | undefined = TIERS[tierIndex(tier) + 1];
  const end = next?.minRating ?? null;
  if (tier.minRating === null) return `below ${end}`;
  return end === null ? `${tier.minRating} and above` : `${tier.minRating} to ${end - 1}`;
}
