import { expect, expectTypeOf, test } from "vitest";
import type {
  BoardShape,
  ClientMessages,
  EconomyEvent,
  GameState,
  ServerMessages,
  VisibleState,
} from "./index.ts";
import * as shared from "./index.ts";

// The type checks below run in `pnpm typecheck`, not in `pnpm test`.

test("the contract has every message and economy event from the project guide", () => {
  expectTypeOf<keyof ClientMessages | keyof ServerMessages>().toEqualTypeOf<
    | "joinQueue"
    | "matchFound"
    | "move"
    | "moveRejected"
    | "moveAccepted"
    | "undo"
    | "undoAccepted"
    | "resign"
    | "leaveQueue"
    | "queued"
    | "inviteCreated"
    | "error"
    | "opponentProgress"
    | "clockSync"
    | "powerUpUsed"
    | "matchEnd"
    | "reconnect"
    | "economyEvent"
  >();
  expectTypeOf<EconomyEvent["type"]>().toEqualTypeOf<
    "rewardGranted" | "purchase" | "entryFee" | "payout"
  >();
});

test("messages to the client carry only the visible state or the board shape", () => {
  expectTypeOf<ServerMessages["matchFound"]["state"]>().toEqualTypeOf<VisibleState>();
  expectTypeOf<ServerMessages["reconnect"]["state"]>().toEqualTypeOf<VisibleState>();
  expectTypeOf<ServerMessages["moveRejected"]["state"]>().toEqualTypeOf<VisibleState>();
  expectTypeOf<ServerMessages["undoAccepted"]["state"]>().toEqualTypeOf<VisibleState>();
  expectTypeOf<ServerMessages["opponentProgress"]["board"]>().toEqualTypeOf<BoardShape>();
  expectTypeOf<GameState>().not.toExtend<VisibleState>();
});

test("undo is allowed in every mode but costs time in Ranked, power-ups are only in Arcade", () => {
  for (const [mode, rules] of Object.entries(shared.MATCH_RULES)) {
    expect(rules.undo).toBe(true);
    expect(rules.powerUps).toBe(mode === "arcade");
    expect(rules.rated && rules.powerUps).toBe(false);
    expect(rules.undoPenaltyMs).toBe(rules.rated ? 2_000 : 0);
  }
});

test("the package exports the functions both halves need", () => {
  expect(shared).toMatchObject({
    createDeal: expect.any(Function),
    createGame: expect.any(Function),
    toVisibleState: expect.any(Function),
    toBoardShape: expect.any(Function),
    validateMove: expect.any(Function),
    applyMove: expect.any(Function),
    applyMoveToView: expect.any(Function),
    predictMove: expect.any(Function),
    fillRevealed: expect.any(Function),
    undoLast: expect.any(Function),
    canAutoComplete: expect.any(Function),
    nextAutoMove: expect.any(Function),
    compareAtTimeout: expect.any(Function),
  });
});
