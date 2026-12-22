const SHOWN_FROM_MS = 3000;
const GO_MS = 700;

/** "3", "2", "1" before the start and "Go!" just after it. Null the rest of the time. */
export function countdownText(now: number, startsAt: number): string | null {
  const left = startsAt - now;
  // A clock estimate that is slightly off must not flash a "4".
  if (left > SHOWN_FROM_MS || left <= -GO_MS) return null;
  return left > 0 ? String(Math.ceil(left / 1000)) : "Go!";
}
