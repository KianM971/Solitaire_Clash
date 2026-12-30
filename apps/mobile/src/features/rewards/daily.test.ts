import type { BalanceChange, DailyReward } from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import {
  canClaim,
  countdownText,
  durationText,
  progressOf,
  rewardText,
  secondsLeft,
  stripDays,
  todayRow,
} from "./daily.ts";

const coins = (amount: number): BalanceChange => ({ currency: "coins", amount });
const DAYS = [
  [coins(1)],
  [coins(20)],
  [coins(30)],
  [coins(40)],
  [coins(50)],
  [coins(60)],
  [coins(70), { currency: "gems", amount: 5 }],
] as const;
/** What a newer server could send. */
const UNKNOWN = { currency: "stars", amount: 3 } as unknown as BalanceChange;

const daily = (day: number, claimable: boolean, days: DailyReward["days"] = DAYS): DailyReward => ({
  day,
  claimable,
  nextClaimAt: 0,
  days,
});
/** One letter per day: `x` claimed, `.` not, and in capitals or as `o` if it is today. */
const strip = (reward: DailyReward) =>
  stripDays(reward)
    .map(({ claimed, isToday }) => (claimed ? (isToday ? "X" : "x") : isToday ? "o" : "."))
    .join("");

describe("day strip", () => {
  it("marks claimed days and today", () => {
    expect(strip(daily(1, true))).toBe("o......");
    expect(strip(daily(2, false))).toBe("X......");
    expect(strip(daily(3, true))).toBe("xxo....");
    expect(strip(daily(4, false))).toBe("xxX....");
    expect(strip(daily(7, true))).toBe("xxxxxxo");
  });

  it("shows the whole cycle as claimed after day 7", () => {
    expect(strip(daily(1, false))).toBe("xxxxxxX");
    expect(progressOf(daily(1, false))).toEqual({ today: 7, claimed: 7, length: 7 });
  });

  it("says everything in words", () => {
    const labels = stripDays(daily(2, true)).map(({ label }) => label);
    expect(labels[0]).toBe("Day 1. 1 coin. Claimed");
    expect(labels[1]).toBe("Day 2, today. 20 coins. Not claimed yet");
    expect(labels[6]).toBe("Day 7, the big one. 70 coins and 5 gems. Still to come");
  });

  it("survives rewards it does not know", () => {
    expect(rewardText([UNKNOWN])).toBe("A reward");
    expect(rewardText([coins(20), UNKNOWN])).toBe("20 coins and more");
    expect(rewardText([])).toBe("A reward");
    expect(rewardText(undefined)).toBe("A reward");
    expect(strip(daily(1, true, []))).toBe("");
    expect(strip(daily(1, true, [[UNKNOWN], []]))).toBe("o.");
  });
});

describe("countdown", () => {
  it("shows minutes for hours, and seconds in the last one", () => {
    const text = (ms: number) => durationText(secondsLeft(ms, 0));
    expect(text(86_400_000)).toBe("24 h 0 min");
    expect(text(25_920_000 - 1)).toBe("7 h 12 min");
    expect(text(3_600_001)).toBe("1 h 1 min");
    expect(text(3_600_000)).toBe("1 h 0 min");
    expect(text(3_599_000)).toBe("59 min 59 s");
    expect(text(60_000)).toBe("1 min 0 s");
    expect(text(1)).toBe("1 s");
    expect(text(0)).toBe("0 s");
    expect(text(-5000)).toBe("0 s");
  });

  it("says what the time is for", () => {
    expect(countdownText(true, 7260)).toBe("2 h 1 min left to claim");
    expect(countdownText(false, 7260)).toBe("Next reward in 2 h 1 min");
    expect(countdownText(false, 3660, true)).toBe("Next reward in 1 hour 1 minute");
    expect(countdownText(false, 0)).toBe("A new day has started.");
  });
});

describe("today's reward", () => {
  const online = { connection: "connected", claiming: null } as const;
  const offline = { connection: "offline", claiming: null } as const;

  it("can be claimed once, only online", () => {
    expect(todayRow(daily(2, true), online, 60)).toEqual({
      title: "20 coins",
      detail: "Day 2. Ready to claim",
      status: "ready",
    });
    const claiming = { ...online, claiming: { failure: null } };
    expect(todayRow(daily(2, true), claiming, 60).status).toBe("claiming");
    expect(todayRow(daily(2, true), offline, 60).status).toBe("unavailable");
  });

  it("shows what was claimed and what comes next", () => {
    expect(todayRow(daily(3, false), online, 60)).toEqual({
      title: "20 coins",
      detail: "Claimed. Next: 30 coins.",
      status: "claimed",
    });
    expect(todayRow(daily(1, false), offline, 60)).toMatchObject({
      title: "70 coins and 5 gems",
      detail: "Claimed. Next: 1 coin.",
      status: "claimed",
    });
  });

  it("offers another try only when the server says that nothing was claimed", () => {
    const status = (connection: "connected" | "offline", failure: "noAnswer" | "notClaimable") =>
      todayRow(daily(2, true), { connection, claiming: { failure } }, 60).status;
    expect(status("offline", "noAnswer")).toBe("unavailable");
    expect(status("connected", "noAnswer")).toBe("ready");
    expect(status("connected", "notClaimable")).toBe("unavailable");
    const failed = { ...online, claiming: { failure: "internal" } } as const;
    expect(todayRow(daily(2, true), failed, 60).status).toBe("ready");
  });

  it("offers nothing from yesterday once the new day has started", () => {
    for (const claimable of [true, false]) {
      expect(todayRow(daily(2, claimable), online, 0).status).toBe("unavailable");
      expect(todayRow(daily(2, claimable), offline, 0).status).toBe("unavailable");
    }
  });
});

it("has no red dot without a connection or an account", () => {
  const account = { daily: daily(1, true) } as Parameters<typeof canClaim>[0]["account"];
  expect(canClaim({ connection: "connected", account })).toBe(true);
  expect(canClaim({ connection: "offline", account })).toBe(false);
  expect(canClaim({ connection: "connecting", account: null })).toBe(false);
});
