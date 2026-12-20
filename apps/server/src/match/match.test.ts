import { createDeal, type PlayerInfo } from "@solitaire-clash/shared";
import { expect, test } from "vitest";
import { Match } from "./match.ts";
import { TEST_SEED, WINNING_MOVES } from "./test-helpers.ts";

const START = 1_000;
const END = 100_000;

function player(playerId: string): PlayerInfo {
  return { playerId, displayName: playerId, rating: null, title: null, isGhost: false };
}

function createMatch(endsAt: number | null = END): Match {
  return new Match({
    matchId: "match",
    mode: "friend",
    players: [player("anna"), player("ben")],
    deck: createDeal(TEST_SEED),
    startsAt: START,
    endsAt,
  });
}

/** Plays the winning line from the player's current move up to, but not including, `until`. */
function playUntil(match: Match, playerId: string, until: number, now: number): void {
  for (let seq = match.moveCount(playerId); seq < until; seq++) {
    const played = match.play(playerId, { seq, move: WINNING_MOVES[seq] }, now);
    expect(played.type).toBe("accepted");
  }
}

const movesToFoundation = WINNING_MOVES.flatMap((move, index) =>
  move.type.endsWith("ToFoundation") ? [index] : [],
);
/** The number of moves after which the player has this many cards on the foundations. */
const movesFor = (cards: number) => (movesToFoundation[cards - 1] as number) + 1;

test("the first player to clear the deal wins, and nothing changes that afterwards", () => {
  const match = createMatch(null);
  playUntil(match, "ben", WINNING_MOVES.length - 1, START);
  expect(match.result).toBeNull();
  playUntil(match, "ben", WINNING_MOVES.length, START);
  expect(match.result).toEqual({ winnerId: "ben", reason: "cleared" });
  match.forfeit("ben");
  expect(match.result).toEqual({ winnerId: "ben", reason: "cleared" });
});

test("both players start from the same deal", () => {
  const match = createMatch();
  expect(match.snapshot("anna").state).toEqual(match.snapshot("ben").state);
});

test("moves count only from the start until the end of the match", () => {
  const match = createMatch();
  const move = WINNING_MOVES[0];
  const refused = { type: "rejected", message: { seq: 0, reason: "matchNotRunning" } };
  expect(match.play("anna", { seq: 0, move }, START - 1)).toMatchObject(refused);
  expect(match.play("anna", { seq: 0, move }, END)).toMatchObject(refused);
  expect(match.result).toEqual({ winnerId: null, reason: "timeout" });
  expect(match.moveCount("anna")).toBe(0);
});

test("a wrong seq is ignored, whatever else the message says", () => {
  const match = createMatch();
  const move = WINNING_MOVES[0];
  for (const seq of [1, -1, 0.5, "0", null, undefined, Number.NaN]) {
    expect(match.play("anna", { seq, move }, START)).toEqual({ type: "ignored" });
  }
  for (const payload of [null, undefined, 0, "move", [], { move }]) {
    expect(match.play("anna", payload, START)).toEqual({ type: "ignored" });
  }
  expect(match.play("anna", { seq: 0, move }, START).type).toBe("accepted");
});

test("a refused move gets the reason and the real state", () => {
  const match = createMatch();
  const { state } = match.snapshot("anna");
  const reasons = [
    [undefined, "malformed"],
    [{ type: "win" }, "malformed"],
    [{ type: "draw", extra: 1 }, "malformed"],
    [{ type: "recycle" }, "stockNotEmpty"],
    [{ type: "wasteToFoundation" }, "noCard"],
  ] as const;
  for (const [move, reason] of reasons) {
    expect(match.play("anna", { seq: 0, move }, START)).toEqual({
      type: "rejected",
      message: { seq: 0, reason, state },
    });
  }
});

test("on time-out the most foundation cards win", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(2), START);
  playUntil(match, "ben", movesFor(3), START + 50);
  match.timeOut();
  expect(match.result).toEqual({ winnerId: "ben", reason: "timeout" });
});

test("on time-out with equal cards, whoever reached that count first wins", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(1), START + 20);
  playUntil(match, "ben", movesFor(1), START + 10);
  // A later move that leaves the foundations alone does not count.
  match.play("ben", { seq: movesFor(1), move: { type: "draw" } }, START + 30);
  expect(match.moveCount("ben")).toBe(movesFor(1) + 1);
  match.timeOut();
  expect(match.result).toEqual({ winnerId: "ben", reason: "timeout" });
});

test("on time-out an exact tie is a draw", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(3), START + 20);
  playUntil(match, "ben", movesFor(3), START + 20);
  match.timeOut();
  expect(match.result).toEqual({ winnerId: null, reason: "timeout" });
});

test("a forfeit makes the opponent win, even when the opponent is behind", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(3), START);
  match.forfeit("anna");
  expect(match.result).toEqual({ winnerId: "ben", reason: "forfeit" });
});

test("a snapshot shows the own game and only the shape of the opponent's", () => {
  const match = createMatch();
  playUntil(match, "ben", 10, START);
  match.setConnected("ben", false);
  const snapshot = match.snapshot("anna");
  expect(Object.keys(snapshot).sort()).toEqual(
    ["endsAt", "matchId", "mode", "opponents", "progress", "startsAt", "state", "you"].sort(),
  );
  expect(snapshot.you.playerId).toBe("anna");
  expect(snapshot.opponents).toEqual([player("ben")]);
  expect(snapshot.state.moveCount).toBe(0);
  expect(snapshot.progress).toMatchObject([{ playerId: "ben", connected: false }]);
  expect(JSON.stringify(snapshot.progress)).not.toMatch(/suit|rank/);
});
