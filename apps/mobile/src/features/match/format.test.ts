import type { FinalStanding, MatchEndMessage } from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import {
  endReasonText,
  formatFromRoute,
  formatRaceTime,
  otherFormatText,
  rewardText,
  standingRows,
} from "./format.ts";

const YOU = "you";
const THEM = "them";

const standing = (playerId: string, more: Partial<FinalStanding> = {}): FinalStanding => ({
  playerId,
  foundationCount: 10,
  foundationCountSince: 61_000,
  penaltyMs: 0,
  moveCount: 40,
  ...more,
});

const end = (more: Partial<MatchEndMessage>): MatchEndMessage => ({
  matchId: "m",
  series: null,
  winnerId: YOU,
  reason: "timeout",
  forfeit: null,
  endedAt: 100_000,
  standings: [standing(YOU), standing(THEM)],
  rating: null,
  ...more,
});

const text = (more: Partial<MatchEndMessage>) => endReasonText(end(more), YOU, "Kim");

describe("otherFormatText", () => {
  it("speaks up only if the server plays another format than the host chose", () => {
    expect(otherFormatText("bestOf3", "bestOf3")).toBeNull();
    expect(otherFormatText("bestOf3", "single")).toBe(
      "This server can't play Best of 3 yet. You are playing 1v1.",
    );
  });
});

describe("formatFromRoute", () => {
  it("takes every format, and plays everything else as a single game", () => {
    expect(formatFromRoute("timeLimit")).toBe("timeLimit");
    expect(formatFromRoute("bestOf3")).toBe("bestOf3");
    for (const other of [undefined, "", "single", "toString", ["bestOf3"]]) {
      expect(formatFromRoute(other)).toBe("single");
    }
  });
});

describe("endReasonText", () => {
  it("says who gave up or lost the connection", () => {
    const forfeit = (playerId: string, kind: "quit" | "disconnect") =>
      text({ reason: "forfeit", forfeit: { playerId, kind } });
    expect(forfeit(YOU, "quit")).toBe("You gave up.");
    expect(forfeit(THEM, "quit")).toBe("Kim gave up.");
    expect(forfeit(YOU, "disconnect")).toBe(
      "You lost the connection and did not come back in time.",
    );
    expect(forfeit(THEM, "disconnect")).toMatch(/^Kim lost the connection/);
  });

  it("explains a time-out by cards, then by who got there first", () => {
    expect(text({ standings: [standing(YOU, { foundationCount: 11 }), standing(THEM)] })).toBe(
      "Time ran out. You had more cards on the foundations.",
    );
    expect(text({ winnerId: THEM })).toMatch(/same number of cards, but Kim got there first/);
    expect(text({ winnerId: null })).toMatch(/both players level/);
    const none = { foundationCount: 0, foundationCountSince: null };
    expect(
      text({ winnerId: null, standings: [standing(YOU, none), standing(THEM, none)] }),
    ).toMatch(/nobody had a card/);
  });

  it("names who cleared the deal first, and an aborted match", () => {
    expect(text({ reason: "cleared" })).toBe("You cleared the deal first.");
    expect(text({ reason: "cleared", winnerId: THEM })).toBe("Kim cleared the deal first.");
    expect(text({ reason: "aborted", winnerId: null })).toMatch(/does not count/);
  });
});

describe("rewardText", () => {
  it("names what the server paid", () => {
    expect(rewardText({ currency: "coins", amount: 50 })).toBe("50 coins");
    expect(rewardText({ currency: "coins", amount: 1 })).toBe("1 coin");
    expect(rewardText({ currency: "gems", amount: 5 })).toBe("5 gems");
    expect(rewardText({ currency: "xp", amount: 1 })).toBe("1 XP");
  });
});

describe("standingRows", () => {
  it("puts you first, whatever the order, and shows penalties only if there are any", () => {
    const standings = [
      standing(THEM, { foundationCount: 0, foundationCountSince: null }),
      standing(YOU),
    ];
    expect(standingRows(end({ standings }), YOU, 1_000)).toEqual([
      { label: "Foundation cards", you: "10 / 52", opponent: "0 / 52" },
      { label: "Reached at", you: "1:00.0", opponent: "\u2013" },
      { label: "Moves and undos", you: "40", opponent: "40" },
    ]);
    const penalized = [standing(YOU, { penaltyMs: 4000 }), standing(THEM)];
    expect(standingRows(end({ standings: penalized }), YOU, 0)).toContainEqual({
      label: "Undo penalty",
      you: "+4 s",
      opponent: "+0 s",
    });
  });

  it("formats race times with tenths", () => {
    expect(formatRaceTime(245_390)).toBe("4:05.3");
    expect(formatRaceTime(-5)).toBe("0:00.0");
  });
});
