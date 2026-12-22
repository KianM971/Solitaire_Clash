import { MATCH_FORMATS } from "@solitaire-clash/shared";

const { timeLimitMs } = MATCH_FORMATS.timeLimit;
if (timeLimitMs === null) throw new Error("The time limit mode has no time limit");
export const TIME_LIMIT_MS: number = timeLimitMs;

/** For 3-2-1, as before a match. */
export const COUNTDOWN_MS = 3000;

/**
 * When a game alone runs. Only points in time, so it does not matter whether the app was open in
 * between: time in the background counts.
 */
export interface RunTimes {
  readonly startsAt: number;
  readonly endsAt: number;
}

export type RunPhase = "countdown" | "running" | "over";

export function startRun(now: number): RunTimes {
  const startsAt = now + COUNTDOWN_MS;
  return { startsAt, endsAt: startsAt + TIME_LIMIT_MS };
}

/** Moves count only while it is `running`. The moment the time is up is already too late. */
export function runPhase({ startsAt, endsAt }: RunTimes, now: number): RunPhase {
  if (now < startsAt) return "countdown";
  return now < endsAt ? "running" : "over";
}

/** How long until the phase changes. Null once it is over. */
export function untilNextPhase(run: RunTimes, now: number): number | null {
  const phase = runPhase(run, now);
  if (phase === "over") return null;
  return (phase === "countdown" ? run.startsAt : run.endsAt) - now;
}

/** How a clock that counts down looks. */
export type ClockState = "normal" | "warning" | "last";

/** The seconds a clock shows. Rounded up, so it shows 0 only when the time is up. */
export function secondsLeft(leftMs: number): number {
  return Math.max(0, Math.ceil(leftMs / 1000));
}

export function clockState(seconds: number): ClockState {
  if (seconds > 30) return "normal";
  return seconds > 10 ? "warning" : "last";
}

/** For screen readers, which read "1:05" as a time of day. */
export function spokenTime(seconds: number): string {
  const parts = [
    [Math.floor(seconds / 60), "minute"],
    [seconds % 60, "second"],
  ] as const;
  const spoken = parts
    .filter(([count]) => count > 0)
    .map(([count, unit]) => `${count} ${unit}${count === 1 ? "" : "s"}`);
  return spoken.join(" ") || "0 seconds";
}
