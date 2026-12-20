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
    | "cardRevealed"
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
  expectTypeOf<ServerMessages["opponentProgress"]["board"]>().toEqualTypeOf<BoardShape>();
  expectTypeOf<GameState>().not.toExtend<VisibleState>();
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
    compareAtTimeout: expect.any(Function),
  });
});
