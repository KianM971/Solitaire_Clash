/**
 * How hard a solvable deal is, from 0 (easiest) to 100. FIRST PROPOSAL, not tuned on real players.
 *
 *     difficulty = 100 * log10(positions / 100) / 3, rounded and kept within 0 to 100
 *
 * `positions` is how many different positions the solver found until it had a win. The solver goes
 * for the most promising move first, so a deal that plays itself needs few positions and one with
 * many dead ends needs a lot. The logarithm is there because that number runs from about 100 to
 * 100,000: ten times as many positions add 33 points.
 *
 * The length of the solution is left out on purpose: it hardly differs between easy and hard deals.
 *
 * The number depends on the search, so changing the search makes old and new scores differ.
 */
export function difficultyScore(positions: number): number {
  const score = Math.round((100 * Math.log10(positions / 100)) / 3);
  return Math.min(100, Math.max(0, score));
}
