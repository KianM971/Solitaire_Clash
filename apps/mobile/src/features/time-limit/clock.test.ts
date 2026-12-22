import { MATCH_FORMATS } from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import {
  COUNTDOWN_MS,
  clockState,
  runPhase,
  secondsLeft,
  spokenTime,
  startRun,
  untilNextPhase,
} from "./clock.ts";

const NOW = 1_000_000;

describe("a run against the clock", () => {
  const run = startRun(NOW);

  it("starts after the countdown and lasts as long as the contract says", () => {
    expect(run.startsAt).toBe(NOW + COUNTDOWN_MS);
    expect(run.endsAt - run.startsAt).toBe(MATCH_FORMATS.timeLimit.timeLimitMs);
  });

  it("runs from the start up to, but not at, the end", () => {
    expect(runPhase(run, NOW)).toBe("countdown");
    expect(runPhase(run, run.startsAt - 1)).toBe("countdown");
    expect(runPhase(run, run.startsAt)).toBe("running");
    expect(runPhase(run, run.endsAt - 1)).toBe("running");
    expect(runPhase(run, run.endsAt)).toBe("over");
  });

  it("is over when the app comes back long after the end", () => {
    expect(runPhase(run, run.endsAt + 3_600_000)).toBe("over");
    expect(untilNextPhase(run, run.endsAt + 3_600_000)).toBeNull();
  });

  it("knows when to look again", () => {
    expect(untilNextPhase(run, NOW)).toBe(COUNTDOWN_MS);
    expect(untilNextPhase(run, run.startsAt)).toBe(120_000);
    expect(untilNextPhase(run, run.endsAt - 5)).toBe(5);
    expect(untilNextPhase(run, run.endsAt)).toBeNull();
  });
});

describe("the clock that counts down", () => {
  const stateAt = (leftMs: number) => clockState(secondsLeft(leftMs));

  it("changes exactly when it shows 0:30 and 0:10", () => {
    expect(stateAt(30_001)).toBe("normal");
    expect(stateAt(30_000)).toBe("warning");
    expect(stateAt(10_001)).toBe("warning");
    expect(stateAt(10_000)).toBe("last");
    expect(stateAt(1)).toBe("last");
  });

  it("shows 0 only when the time is up", () => {
    expect(secondsLeft(1)).toBe(1);
    expect(secondsLeft(0)).toBe(0);
    expect(secondsLeft(-5000)).toBe(0);
  });

  it("is read aloud in words", () => {
    expect(spokenTime(120)).toBe("2 minutes");
    expect(spokenTime(61)).toBe("1 minute 1 second");
    expect(spokenTime(25)).toBe("25 seconds");
    expect(spokenTime(0)).toBe("0 seconds");
  });
});
