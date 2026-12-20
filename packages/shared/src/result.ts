/** A player's standing when the time limit runs out. */
export interface TimeoutStanding {
  readonly foundationCount: number;
  /** Server time in ms of the last change to `foundationCount`. */
  readonly foundationCountSince: number;
}

/**
 * Ranks two players when time runs out. Negative: `a` wins. Positive: `b` wins. 0: draw.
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
