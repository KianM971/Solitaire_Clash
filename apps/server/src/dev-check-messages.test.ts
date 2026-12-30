import {
  applyMove,
  createDeal,
  createGame,
  type GameState,
  MATCH_RULES,
  type MatchEndMessage,
  type MatchSnapshot,
  type Move,
  type OpponentProgress,
  toBoardShape,
  toVisibleState,
} from "@solitaire-clash/shared";
import { expect, test } from "vitest";
import { findMessageProblem, type ReceivedMessage } from "./dev-check-messages.ts";

const SEED = "5".padStart(64, "0");
const DEAL = createGame(createDeal(SEED));
const DRAW: Move = { type: "draw" };

const drawn = applyMove(DEAL, DRAW);
if (!drawn.ok) throw new Error("A new game must allow a draw");
const ACCEPTED: ReceivedMessage = {
  type: "moveAccepted",
  payload: { seq: 0, revealed: drawn.revealed },
};
const PROGRESS: OpponentProgress = {
  playerId: "friend",
  board: toBoardShape(DEAL),
  connected: true,
  graceEndsAt: null,
  clearedAt: null,
};

function check(...messages: ReceivedMessage[]) {
  return findMessageProblem(
    messages,
    new Map<number, Move | "undo">([
      [0, DRAW],
      [1, "undo"],
    ]),
    DEAL,
    SEED,
  );
}

function rejected(state: GameState): ReceivedMessage {
  const payload = { seq: 0, reason: "noCard", undoCount: 0, penaltyMs: 0 } as const;
  return { type: "moveRejected", payload: { ...payload, state: toVisibleState(state) } };
}

test("a normal game has no problem", () => {
  const undone = { ...toVisibleState(DEAL), moveCount: 2 };
  expect(
    check(
      rejected(DEAL),
      ACCEPTED,
      rejected(drawn.state),
      { type: "undoAccepted", payload: { seq: 1, state: undone, undoCount: 0, penaltyMs: 0 } },
      { type: "opponentProgress", payload: PROGRESS },
    ),
  ).toBeNull();
});

test("finds a card that is not turned over yet", () => {
  expect(check(rejected(drawn.state))).toContain("has not turned over");
  const wrong = DEAL.stock.slice(0, 1);
  expect(check({ type: "moveAccepted", payload: { seq: 0, revealed: wrong } })).toContain(
    "exactly the cards",
  );
});

test("finds the seed and server-only data", () => {
  const extra = (field: object) =>
    check({ type: "opponentProgress", payload: { ...PROGRESS, ...field } });
  expect(extra({ note: `x${SEED}` })).toContain("the seed");
  expect(extra({ dealId: "1" })).toContain("server-only");
  expect(extra({ wasteCount: 3 })).toContain("more or less");
  expect(extra({ board: { ...PROGRESS.board, stockCount: 3 } })).toContain("more or less");
});

test("finds fields that are not in the contract, in every part of a message", () => {
  const player = (playerId: string) => ({
    playerId,
    displayName: playerId,
    rating: null,
    title: null,
    isGhost: false,
  });
  const snapshot: MatchSnapshot = {
    matchId: "match",
    mode: "friend",
    format: "single",
    series: null,
    rules: MATCH_RULES.friend,
    you: player("host"),
    opponents: [player("friend")],
    progress: [PROGRESS],
    state: toVisibleState(DEAL),
    undoCount: 0,
    penaltyMs: 0,
    startsAt: 1,
    endsAt: null,
    result: null,
  };
  const found = (field: object) =>
    check({ type: "matchFound", payload: { ...snapshot, ...field } });
  const leak = { order: [1, 2] };

  expect(found({})).toBeNull();
  expect(found(leak)).toContain("more or less");
  expect(found({ rules: { ...snapshot.rules, ...leak } })).toContain("more or less");
  expect(found({ you: { ...snapshot.you, ...leak } })).toContain("more or less");
  expect(found({ opponents: [{ ...player("friend"), ...leak }] })).toContain("more or less");
  expect(found({ progress: [{ ...PROGRESS, ...leak }] })).toContain("more or less");

  const rematch = { matchId: "match", wantedBy: ["host"], expiresAt: 1, closed: null };
  const rematchWith = (field: object) =>
    check({ type: "rematchUpdate", payload: { ...rematch, ...field } });
  expect(rematchWith({})).toBeNull();
  expect(rematchWith(leak)).toContain("more or less");
  expect(rematchWith({ wantedBy: [{ playerId: "host", ...leak }] })).toContain("more or less");

  const accepted = { seq: 0, revealed: drawn.revealed, next: "hearts 5" };
  expect(check({ type: "moveAccepted", payload: accepted })).toContain("more or less");
  const standing = {
    playerId: "host",
    foundationCount: 0,
    foundationCountSince: null,
    penaltyMs: 0,
    moveCount: 0,
  };
  const end = (field: object): MatchEndMessage => ({
    matchId: "match",
    winnerId: null,
    reason: "timeout",
    forfeit: null,
    endedAt: 1,
    series: null,
    standings: [{ ...standing, ...field }],
    rating: null,
  });
  expect(check({ type: "matchEnd", payload: end({}) })).toBeNull();
  expect(check({ type: "matchEnd", payload: end(leak) })).toContain("more or less");
  expect(found({ result: end(leak) })).toContain("more or less");
  const seriesState = {
    seriesId: "series",
    gameNumber: 1,
    wins: [{ playerId: "host", wins: 1 }],
    nextGameAt: null,
    result: { winnerId: "host", reason: "forfeit" },
  } as const;
  const inSeries = (field: object) => [
    check({ type: "seriesUpdate", payload: { ...seriesState, ...field } }),
    found({ series: { ...seriesState, ...field } }),
    check({ type: "matchEnd", payload: { ...end({}), series: { ...seriesState, ...field } } }),
  ];
  expect(inSeries({})).toEqual([null, null, null]);
  for (const field of [
    leak,
    { wins: [{ playerId: "host", wins: 1, ...leak }] },
    { result: { ...seriesState.result, ...leak } },
  ]) {
    for (const problem of inSeries(field)) expect(problem).toContain("more or less");
  }
  expect(check({ type: "queued", payload: { mode: "casual", since: 1 } })).toContain(
    "more or less",
  );
});

test("finds more than the reward in an economyEvent", () => {
  const reward = {
    id: "entry",
    createdAt: 1,
    type: "rewardGranted",
    reason: "matchPlayed",
    matchId: "match",
    changes: [{ currency: "xp", amount: 1 }],
    items: [],
    balances: { coins: 0, gems: 0, xp: 1 },
  } as const;
  const found = (field: object) =>
    check({ type: "economyEvent", payload: { ...reward, ...field } });
  const leak = { playerId: "friend" };

  expect(found({})).toBeNull();
  expect(found(leak)).toContain("more or less");
  expect(found({ changes: [{ ...reward.changes[0], ...leak }] })).toContain("more or less");
  expect(found({ balances: { ...reward.balances, ...leak } })).toContain("more or less");
  expect(found({ items: [{ itemId: "x", quantity: 1 }] })).toContain("more or less");
});

test("finds a state that does not follow from the moves", () => {
  expect(check(ACCEPTED, rejected(DEAL))).toContain("not what the moves");
});
