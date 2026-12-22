export const COUNT_UP_MS = 600;

/** The number to show `elapsedMs` after a change: fast at first, then slowing down to `to`. */
export function countUp(from: number, to: number, elapsedMs: number): number {
  const part = Math.min(1, Math.max(0, elapsedMs / COUNT_UP_MS));
  return Math.round(from + (to - from) * (1 - (1 - part) ** 3));
}
