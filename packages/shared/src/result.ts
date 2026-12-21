/** A player's standing when neither player can play on. */
export interface TimeoutStanding {
  readonly foundationCount: number;
  /** When `foundationCount` last changed, in ms on the player's own clock (with penalties). */
  readonly foundationCountSince: number;
}

/**
 * Ranks two players when time runs out, or when one of them has cleared the deal and the other can
 * no longer be faster. Negative: `a` wins. Positive: `b` wins. 0: draw.
 *
 * Most foundation cards wins. If equal, whoever reached that count first wins. A card that is moved
 * back to the tableau and returned to the foundation counts from its return. Two players without
 * any foundation cards draw.
 */
export function compareAtTimeout(a: TimeoutStanding, b: TimeoutStanding): number {
  if (a.foundationCount !== b.foundationCount) return b.foundationCount - a.foundationCount;
  if (a.foundationCount === 0) return 0;
  return a.foundationCountSince - b.foundationCountSince;
}
