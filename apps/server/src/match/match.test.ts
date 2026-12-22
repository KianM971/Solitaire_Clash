import {
  createDeal,
  MATCH_FORMATS,
  type MatchFormat,
  type MatchMode,
  type PlayerInfo,
} from "@solitaire-clash/shared";
import { expect, test } from "vitest";
import { Match } from "./match.ts";
import { TEST_SEED, WINNING_MOVES } from "./test-helpers.ts";

const START = 1_000;
const END = 100_000;

function player(playerId: string): PlayerInfo {
  return { playerId, displayName: playerId, rating: null, title: null, isGhost: false };
}

function createMatch(
  endsAt: number | null = END,
  mode: MatchMode = "friend",
  format: MatchFormat = "single",
): Match {
  return new Match({
    matchId: "match",
    mode,
    format,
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
  expect(match.result).toMatchObject({ winnerId: "ben", reason: "cleared" });
  match.forfeit("ben", "quit", START + 1);
  match.abort(START + 1);
  expect(match.result).toMatchObject({ winnerId: "ben", reason: "cleared", endedAt: START });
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
  expect(match.result).toMatchObject({ winnerId: null, reason: "timeout" });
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
      message: { seq: 0, reason, state, undoCount: 0, penaltyMs: 0 },
    });
  }
});

test("on time-out the most foundation cards win", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(2), START);
  playUntil(match, "ben", movesFor(3), START + 50);
  match.settle(END);
  expect(match.result).toMatchObject({ winnerId: "ben", reason: "timeout" });
});

test("on time-out with equal cards, whoever reached that count first wins", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(1), START + 20);
  playUntil(match, "ben", movesFor(1), START + 10);
  // A later move that leaves the foundations alone does not count.
  match.play("ben", { seq: movesFor(1), move: { type: "draw" } }, START + 30);
  expect(match.moveCount("ben")).toBe(movesFor(1) + 1);
  match.settle(END);
  expect(match.result).toMatchObject({ winnerId: "ben", reason: "timeout" });
});

test("on time-out an exact tie is a draw", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(3), START + 20);
  playUntil(match, "ben", movesFor(3), START + 20);
  match.settle(END);
  expect(match.result).toMatchObject({ winnerId: null, reason: "timeout" });
});

test("a forfeit makes the opponent win, even when the opponent is behind", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(3), START);
  match.forfeit("anna", "disconnect", START + 5);
  expect(match.result).toEqual({
    winnerId: "ben",
    reason: "forfeit",
    forfeit: { playerId: "anna", kind: "disconnect" },
    endedAt: START + 5,
  });
});

test("a snapshot shows the own game and only the shape of the opponent's", () => {
  const match = createMatch();
  playUntil(match, "ben", 10, START);
  match.disconnected("ben", START + 30);
  const snapshot = match.snapshot("anna");
  expect(Object.keys(snapshot).sort()).toEqual(
    [
      ...["endsAt", "matchId", "mode", "opponents", "progress", "result", "rules", "startsAt"],
      ...["format", "penaltyMs", "series", "state", "undoCount", "you"],
    ].sort(),
  );
  expect(snapshot.you.playerId).toBe("anna");
  expect(snapshot.opponents).toEqual([player("ben")]);
  expect(snapshot.state.moveCount).toBe(0);
  expect(snapshot.progress).toMatchObject([
    { playerId: "ben", connected: false, graceEndsAt: START + 30, clearedAt: null },
  ]);
  match.reconnected("ben");
  expect(match.progress("ben")).toMatchObject({ connected: true, graceEndsAt: null });
  expect(JSON.stringify(snapshot.progress)).not.toMatch(/suit|rank/);
});

test("undo goes back step by step to the deal, and the game can still be won", () => {
  const match = createMatch();
  const deal = match.snapshot("anna").state;
  playUntil(match, "anna", 12, START);
  const states = Array.from({ length: 12 }, (_, index) =>
    match.undo("anna", { seq: 12 + index }, START),
  );
  for (const [index, undone] of states.entries()) {
    expect(undone).toMatchObject({ type: "accepted", message: { undoCount: 11 - index } });
  }
  expect(match.snapshot("anna").state).toEqual({ ...deal, moveCount: 24 });
  expect(match.undo("anna", { seq: 24 }, START)).toMatchObject({
    type: "rejected",
    message: { seq: 24, reason: "nothingToUndo", undoCount: 0 },
  });
  for (const [index, move] of WINNING_MOVES.entries()) {
    expect(match.play("anna", { seq: 24 + index, move }, START).type).toBe("accepted");
  }
  expect(match.result).toMatchObject({ winnerId: "anna", reason: "cleared" });
});

test("an undo with a wrong number, before the start or after the end does nothing", () => {
  const match = createMatch();
  const refused = { type: "rejected", message: { reason: "matchNotRunning" } };
  expect(match.undo("anna", { seq: 0 }, START - 1)).toMatchObject(refused);
  playUntil(match, "anna", 3, START);
  for (const payload of [{ seq: 2 }, { seq: 4 }, {}, null, "undo", undefined]) {
    expect(match.undo("anna", payload, START)).toEqual({ type: "ignored" });
  }
  // A move sent before the undo was known does not count for the state after it.
  expect(match.undo("anna", { seq: 3 }, START).type).toBe("accepted");
  expect(match.play("anna", { seq: 3, move: WINNING_MOVES[3] }, START).type).toBe("ignored");
  expect(match.undo("anna", { seq: 4 }, END)).toMatchObject(refused);
});

test("undoing a foundation card counts for the time-out", () => {
  const match = createMatch();
  playUntil(match, "anna", movesFor(1), START + 10);
  playUntil(match, "ben", movesFor(1), START + 20);
  // Anna was first, but takes the card back and reaches one card again after Ben.
  const seq = movesFor(1);
  expect(match.undo("anna", { seq }, START + 30).type).toBe("accepted");
  const again = { seq: seq + 1, move: WINNING_MOVES[seq - 1] };
  expect(match.play("anna", again, START + 40).type).toBe("accepted");
  match.settle(END);
  expect(match.endMessage()).toEqual({
    matchId: "match",
    winnerId: "ben",
    reason: "timeout",
    forfeit: null,
    endedAt: END,
    series: null,
    standings: [
      {
        playerId: "anna",
        foundationCount: 1,
        foundationCountSince: START + 40,
        penaltyMs: 0,
        moveCount: seq + 2,
      },
      {
        playerId: "ben",
        foundationCount: 1,
        foundationCountSince: START + 20,
        penaltyMs: 0,
        moveCount: seq,
      },
    ],
    rating: null,
  });
});

test("the opponent's board changes only when it is published, also in snapshots", () => {
  const match = createMatch();
  const before = match.progress("ben");
  playUntil(match, "ben", 40, START);
  expect(match.snapshot("anna").progress).toEqual([before]);
  expect(match.publishBoard("ben")).toBe(true);
  expect(match.snapshot("anna").progress).not.toEqual([before]);
  // Nothing new to show.
  expect(match.publishBoard("ben")).toBe(false);
});

test("an aborted match has no winner", () => {
  const match = createMatch();
  playUntil(match, "ben", movesFor(3), START);
  match.abort(START + 9);
  expect(match.snapshot("anna").result).toMatchObject({ winnerId: null, reason: "aborted" });
});

const TWO_MINUTES_END = START + 120_000;

function createTwoMinuteMatch(): Match {
  expect(MATCH_FORMATS.timeLimit.timeLimitMs).toBe(120_000);
  return createMatch(TWO_MINUTES_END, "friend", "timeLimit");
}

test("a snapshot has the format of the match", () => {
  expect(createMatch().snapshot("anna")).toMatchObject({ format: "single", series: null });
  expect(createTwoMinuteMatch().snapshot("anna")).toMatchObject({
    format: "timeLimit",
    series: null,
    rules: { rated: false, undo: true, undoPenaltyMs: 0, powerUps: false },
  });
});

test("a 2-minute match: at time-out the most foundation cards win", () => {
  const match = createTwoMinuteMatch();
  playUntil(match, "anna", movesFor(4), START + 10);
  playUntil(match, "ben", movesFor(5), TWO_MINUTES_END - 1);
  match.settle(TWO_MINUTES_END - 1);
  expect(match.result).toBeNull();
  expect(match.decidesAt()).toBe(TWO_MINUTES_END);
  // Too late, even though the timer has not fired yet.
  const late = { seq: movesFor(4), move: WINNING_MOVES[movesFor(4)] };
  expect(match.play("anna", late, TWO_MINUTES_END)).toMatchObject({
    type: "rejected",
    message: { reason: "matchNotRunning" },
  });
  expect(match.endMessage()).toMatchObject({
    winnerId: "ben",
    reason: "timeout",
    endedAt: TWO_MINUTES_END,
    series: null,
    standings: [{ foundationCount: 4 }, { foundationCount: 5 }],
  });
});

test("a 2-minute match without any foundation cards, or with an exact tie, is a draw", () => {
  for (const moves of [0, movesFor(3)]) {
    const match = createTwoMinuteMatch();
    playUntil(match, "anna", moves, START + 20);
    playUntil(match, "ben", moves, START + 20);
    match.settle(TWO_MINUTES_END);
    expect(match.result).toMatchObject({ winnerId: null, reason: "timeout" });
  }
});

test("a 2-minute match ends at once when a player clears the deal, and undo is free", () => {
  const match = createTwoMinuteMatch();
  wasteUndos(match, "anna", 3, START);
  clear(match, "anna", 60_000);
  expect(match.result).toMatchObject({ winnerId: "anna", reason: "cleared", endedAt: 60_000 });
  expect(match.snapshot("anna").penaltyMs).toBe(0);
});

/** Undoes the last move and plays it again, `times` times. */
function wasteUndos(match: Match, playerId: string, times: number, now: number): void {
  for (let count = 0; count < times; count++) {
    const seq = match.moveCount(playerId);
    const move = WINNING_MOVES[0];
    expect(match.play(playerId, { seq, move }, now).type).toBe("accepted");
    expect(match.undo(playerId, { seq: seq + 1 }, now).type).toBe("accepted");
  }
}

/** Plays the winning line from the deal, whatever the player's number is by now. */
function clear(match: Match, playerId: string, now: number): void {
  for (const move of WINNING_MOVES) {
    const played = match.play(playerId, { seq: match.moveCount(playerId), move }, now);
    expect(played.type).toBe("accepted");
  }
}

test("in Ranked an undo costs two seconds, in a friend match nothing", () => {
  const ranked = createMatch(null, "ranked");
  wasteUndos(ranked, "anna", 3, START);
  expect(ranked.snapshot("anna").penaltyMs).toBe(6_000);
  expect(ranked.snapshot("ben").penaltyMs).toBe(0);
  const friend = createMatch(null);
  wasteUndos(friend, "anna", 3, START);
  expect(friend.snapshot("anna").penaltyMs).toBe(0);
});

test("without a time limit, the opponent gets the penalty time to be faster", () => {
  const match = createMatch(null, "ranked");
  wasteUndos(match, "anna", 2, START);
  clear(match, "anna", 10_000);
  // Cleared at 10 s, plus 4 s for two undos.
  expect(match.result).toBeNull();
  expect(match.progress("anna").clearedAt).toBe(14_000);
  expect(match.decidesAt()).toBe(14_000);
  const seq = match.moveCount("anna");
  expect(match.undo("anna", { seq }, 10_001)).toMatchObject({ message: { reason: "finished" } });

  clear(match, "ben", 13_999);
  expect(match.endMessage()).toMatchObject({
    winnerId: "ben",
    reason: "cleared",
    endedAt: 13_999,
    standings: [
      { playerId: "anna", foundationCountSince: 14_000, penaltyMs: 4_000 },
      { playerId: "ben", foundationCountSince: 13_999, penaltyMs: 0 },
    ],
  });
});

test("the player who cleared first wins once the opponent can no longer be faster", () => {
  const match = createMatch(null, "ranked");
  wasteUndos(match, "anna", 2, START);
  clear(match, "anna", 10_000);
  match.settle(13_999);
  expect(match.result).toBeNull();
  // Too late, even though the timer has not fired yet.
  const refused = { type: "rejected", message: { reason: "matchNotRunning" } };
  expect(match.play("ben", { seq: 0, move: WINNING_MOVES[0] }, 14_000)).toMatchObject(refused);
  expect(match.result).toMatchObject({ winnerId: "anna", reason: "cleared", endedAt: 14_000 });
});

test("the opponent's own undos shorten the time they have left", () => {
  const match = createMatch(null, "ranked");
  wasteUndos(match, "anna", 3, START);
  wasteUndos(match, "ben", 1, START);
  clear(match, "anna", 10_000);
  expect(match.decidesAt()).toBe(14_000);
  wasteUndos(match, "ben", 1, 11_000);
  expect(match.decidesAt()).toBe(12_000);
  const move = WINNING_MOVES[0];
  match.play("ben", { seq: match.moveCount("ben"), move }, 11_500);
  match.undo("ben", { seq: match.moveCount("ben") }, 11_500);
  // The last undo used up more than was left, so the match ends with it.
  expect(match.result).toMatchObject({ winnerId: "anna", endedAt: 11_500 });
});

test("clearing first with fewer undos wins at once", () => {
  const match = createMatch(null, "ranked");
  wasteUndos(match, "anna", 1, START);
  wasteUndos(match, "ben", 1, START);
  clear(match, "anna", 10_000);
  expect(match.result).toMatchObject({ winnerId: "anna", reason: "cleared", endedAt: 10_000 });
});

test("a player who has cleared the deal can leave without losing", () => {
  const match = createMatch(null, "ranked");
  wasteUndos(match, "anna", 2, START);
  clear(match, "anna", 10_000);
  match.forfeit("anna", "quit", 10_500);
  expect(match.result).toBeNull();
  match.settle(14_000);
  expect(match.result).toMatchObject({ winnerId: "anna", reason: "cleared", forfeit: null });
});

test("with a time limit, undos cut the player's own time and not the opponent's", () => {
  const match = createMatch(END, "ranked");
  wasteUndos(match, "anna", 2, START);
  const play = (playerId: string, now: number) =>
    match.play(playerId, { seq: match.moveCount(playerId), move: WINNING_MOVES[0] }, now);
  expect(play("anna", END - 4_000)).toMatchObject({ message: { reason: "finished" } });
  expect(match.result).toBeNull();
  expect(play("ben", END - 1).type).toBe("accepted");
  match.settle(END);
  expect(match.result).toMatchObject({ reason: "timeout", endedAt: END });
});
