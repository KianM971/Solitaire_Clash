import {
  applyMove,
  createDeal,
  createGame,
  type GameState,
  isPending,
  legalMoves,
  type Move,
  predictMove,
  toVisibleState,
} from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import { clearingGame, dealWithQuietMove, seedNumber } from "../../testing/deals.ts";
import {
  fromServerState,
  MAX_BUFFERED_ACTIONS,
  type OptimisticState,
  playMove,
  playUndo,
  receiveRejection,
  receiveReveal,
  receiveUndo,
  shownPenaltyMs,
  undosLeft,
} from "./optimistic.ts";

const draw: Move = { type: "draw" };
const deal = dealWithQuietMove();
const start = fromServerState({ state: deal.view, undoCount: 0, penaltyMs: 0 });

function play(game: GameState, move: Move) {
  const result = applyMove(game, move);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

const viewOf = (state: OptimisticState) => state.history.state;

describe("optimistic moves", () => {
  it("shows a move that reveals nothing at once and sends it with the view's moveCount", () => {
    const step = playMove(start, [deal.quietMove]);
    expect(step.outcome).toBe("applied");
    expect(step.send).toEqual([{ seq: 0, move: deal.quietMove }]);
    expect(viewOf(step.state)).toEqual(predictMove(deal.view, deal.quietMove));
  });

  it("shows a draw at once with a pending card, then fills it in", () => {
    const step = playMove(start, [draw]);
    expect(step.outcome).toBe("applied");
    expect(viewOf(step.state).waste).toEqual([{ pendingSeq: 0, index: 0 }]);
    const drawn = play(deal.game, draw);
    const filled = receiveReveal(step.state, { seq: 0, revealed: drawn.revealed });
    expect(filled.outcome).toBe("applied");
    expect(viewOf(filled.state)).toEqual(toVisibleState(drawn.state));
    expect(filled.state.unconfirmed).toEqual([]);
    // The board goes on with the view the card had while we did not know it.
    expect(Object.values(filled.state.viewKeys)).toEqual(["pending-0-0"]);
    expect(receiveReveal(filled.state, { seq: 0, revealed: drawn.revealed }).outcome).toBe(
      "ignored",
    );
  });

  it("sends several draws without waiting, and fills them in one by one", () => {
    const step = playMove(playMove(start, [draw]).state, [draw]);
    expect(step.send).toEqual([{ seq: 1, move: draw }]);
    const first = play(deal.game, draw);
    const second = play(first.state, draw);
    const one = receiveReveal(step.state, { seq: 0, revealed: first.revealed }).state;
    expect(viewOf(one).waste.map(isPending)).toEqual([false, true]);
    const two = receiveReveal(one, { seq: 1, revealed: second.revealed }).state;
    expect(viewOf(two)).toEqual(toVisibleState(second.state));
  });

  it("holds a move on a pending card, and what follows it, until the card is known", () => {
    const { game, move } = drawThenPlayable();
    const drawn = play(game, draw);
    const fresh = fromServerState({ state: toVisibleState(game), undoCount: 0, penaltyMs: 0 });
    let state = playMove(fresh, [draw]).state;
    const waiting = playMove(state, [move]);
    expect(waiting.outcome).toBe("buffered");
    expect(waiting.send).toEqual([]);
    state = playMove(waiting.state, [draw]).state;
    expect(state.buffered).toHaveLength(2);

    const seq = game.moveCount;
    const step = receiveReveal(state, { seq, revealed: drawn.revealed });
    expect(step.send).toEqual([
      { seq: seq + 1, move },
      { seq: seq + 2, move: draw },
    ]);
    expect(step.state.buffered).toEqual([]);
  });

  it("plays the first legal alternative once the card is known, or drops the move", () => {
    const { game, move } = drawThenPlayable();
    const drawn = play(game, draw);
    const after = toVisibleState(drawn.state);
    const illegal = Array.from(
      { length: 7 },
      (_, to): Move => ({ type: "wasteToTableau", to }),
    ).find(
      (option) =>
        !legalMoves(after).some((legal) => JSON.stringify(legal) === JSON.stringify(option)),
    ) as Move;
    const fresh = fromServerState({ state: toVisibleState(game), undoCount: 0, penaltyMs: 0 });
    const drew = playMove(fresh, [draw]).state;
    const message = { seq: game.moveCount, revealed: drawn.revealed };

    const withChoice = playMove(drew, [illegal, move]).state;
    expect(receiveReveal(withChoice, message).send).toEqual([{ seq: game.moveCount + 1, move }]);
    const without = receiveReveal(playMove(drew, [illegal]).state, message);
    expect(without.send).toEqual([]);
    expect(without.state.buffered).toEqual([]);
  });

  it("moves only the touched card when the player tries twice while waiting", () => {
    const { game, revealed } = drawOntoPlayable();
    const fresh = fromServerState({ state: toVisibleState(game), undoCount: 0, penaltyMs: 0 });
    let state = playMove(fresh, [draw]).state;
    state = playMove(state, WASTE_MOVES).state;
    state = playMove(state, WASTE_MOVES).state;
    expect(state.buffered).toHaveLength(2);
    const step = receiveReveal(state, { seq: game.moveCount, revealed });
    expect(step.send).toHaveLength(1);
    expect(step.state.buffered).toEqual([]);
  });

  it("caps what may wait", () => {
    let state = playMove(start, [draw]).state;
    const move: Move = { type: "wasteToFoundation" };
    for (let index = 0; index < MAX_BUFFERED_ACTIONS; index++)
      state = playMove(state, [move]).state;
    expect(playMove(state, [move]).outcome).toBe("illegal");
  });

  it("refuses an illegal move without sending it", () => {
    const step = playMove(start, [{ type: "recycle" }]);
    expect(step.outcome).toBe("illegal");
    expect(step.send).toEqual([]);
  });

  it("reports a reveal whose cards do not fit as a desync", () => {
    const state = playMove(start, [draw]).state;
    expect(receiveReveal(state, { seq: 0, revealed: [] }).outcome).toBe("desync");
  });

  it("stays in step with the server through a whole game, however late the answers are", () => {
    const { game, moves } = clearingGame();
    for (const delay of [0, 1, 5]) {
      let server = game;
      let state = fromServerState({ state: toVisibleState(game), undoCount: 0, penaltyMs: 0 });
      const wire: { seq: number; move: Move }[] = [];
      const answer = () => {
        const message = wire.shift();
        if (message === undefined) return;
        expect(message.seq).toBe(server.moveCount);
        const result = play(server, message.move);
        server = result.state;
        const step = receiveReveal(state, { seq: message.seq, revealed: result.revealed });
        expect(step.outcome).toBe("applied");
        state = step.state;
        for (const next of step.send) if ("move" in next) wire.push(next);
      };
      for (const move of moves) {
        const step = playMove(state, [move]);
        expect(step.outcome).not.toBe("illegal");
        state = step.state;
        for (const next of step.send) if ("move" in next) wire.push(next);
        // A player acts on what they see, so nothing follows a move that still waits for a card.
        while (wire.length > delay || state.buffered.length > 0) answer();
      }
      while (wire.length > 0) answer();
      expect(viewOf(state)).toEqual(toVisibleState(server));
    }
  });

  it("rolls back to the server's state on a rejection and drops everything else", () => {
    let state = playMove(start, [deal.quietMove]).state;
    state = playMove(state, [draw]).state;
    state = playMove(state, [{ type: "wasteToFoundation" }]).state;
    const message = {
      reason: "doesNotFit",
      state: deal.view,
      undoCount: 0,
      penaltyMs: 0,
    } as const;
    expect(receiveRejection(state, { ...message, seq: 7 }).outcome).toBe("ignored");
    const step = receiveRejection(state, { ...message, seq: 0 });
    expect(step.outcome).toBe("rolledBack");
    expect(step.state).toEqual(start);
  });
});

/** What a tap on a pending waste card can mean. */
const WASTE_MOVES: readonly Move[] = [
  { type: "wasteToFoundation" },
  ...Array.from({ length: 7 }, (_, to): Move => ({ type: "wasteToTableau", to })),
];

/** A game whose next draw can be played from the waste, and then the card under it as well. */
function drawOntoPlayable() {
  const wasteMove = (state: GameState) =>
    legalMoves(toVisibleState(state)).find((option) => option.type.startsWith("wasteTo"));
  for (let number = 1; number < 1000; number++) {
    let game = createGame(createDeal(seedNumber(number)));
    while (game.stock.length > 0) {
      const drawn = play(game, draw);
      const first = wasteMove(drawn.state);
      if (first !== undefined && wasteMove(play(drawn.state, first).state) !== undefined) {
        return { game, revealed: drawn.revealed };
      }
      game = drawn.state;
    }
  }
  throw new Error("No such deal");
}

/** A game whose next draw turns over a card that can be played from the waste at once. */
function drawThenPlayable(): { game: GameState; move: Move } {
  let { game } = clearingGame();
  for (;;) {
    const drawn = play(game, draw);
    const move = legalMoves(toVisibleState(drawn.state)).find((option) =>
      option.type.startsWith("wasteTo"),
    );
    if (move !== undefined) return { game, move };
    game = drawn.state;
  }
}

describe("optimistic undo", () => {
  it("goes back at once, uses up a seq and counts the penalty before the server answers", () => {
    const moved = playMove(start, [deal.quietMove]).state;
    const step = playUndo(moved);
    expect(step.outcome).toBe("applied");
    expect(step.send).toEqual([{ seq: 1 }]);
    expect(step.state.history.state).toEqual({ ...deal.view, moveCount: 2 });
    expect(undosLeft(step.state)).toBe(0);
    expect(shownPenaltyMs(step.state, 2000)).toBe(2000);

    const answer = { seq: 1, state: { ...deal.view, moveCount: 2 }, undoCount: 0, penaltyMs: 2000 };
    const confirmed = receiveUndo(step.state, answer).state;
    expect(shownPenaltyMs(confirmed, 2000)).toBe(2000);
    expect(confirmed.unconfirmed).toEqual([]);
    expect(confirmed.history).toEqual(step.state.history);
    // A repeated answer changes nothing.
    expect(receiveUndo(confirmed, answer).outcome).toBe("ignored");
  });

  it("refuses to undo the deal itself", () => {
    const step = playUndo(start);
    expect(step.outcome).toBe("nothingToUndo");
    expect(step.send).toEqual([]);
  });

  it("undoes a draw before its card has arrived, and the late card changes nothing", () => {
    const step = playUndo(playMove(start, [draw]).state);
    expect(step.outcome).toBe("applied");
    expect(step.send).toEqual([{ seq: 1 }]);
    const { revealed } = play(deal.game, draw);
    const late = receiveReveal(step.state, { seq: 0, revealed });
    expect(late.outcome).toBe("applied");
    expect(viewOf(late.state)).toEqual({ ...deal.view, moveCount: 2 });
  });

  it("fills in the kept views too, so undoing later shows no pending card", () => {
    const state = playMove(playMove(start, [draw]).state, [draw]).state;
    const drawn = play(deal.game, draw);
    const filled = receiveReveal(state, { seq: 0, revealed: drawn.revealed }).state;
    const undone = playUndo(filled).state;
    expect(viewOf(undone)).toEqual({ ...toVisibleState(drawn.state), moveCount: 3 });
  });

  it("drops a move that still waits, without asking the server", () => {
    const waiting = playMove(playMove(start, [draw]).state, [{ type: "wasteToFoundation" }]).state;
    expect(undosLeft(waiting)).toBe(2);
    const step = playUndo(waiting);
    expect(step.outcome).toBe("applied");
    expect(step.send).toEqual([]);
    expect(step.state.buffered).toEqual([]);
    expect(viewOf(step.state).waste).toHaveLength(1);
  });

  it("waits for the server's state when there is no kept view, as after a reconnect", () => {
    const later = { ...deal.view, moveCount: 5 };
    const resumed = fromServerState({ state: later, undoCount: 2, penaltyMs: 4000 });
    expect(undosLeft(resumed)).toBe(2);
    const first = playUndo(resumed);
    expect(first.outcome).toBe("awaitingServer");
    expect(first.send).toEqual([{ seq: 5 }]);
    expect(undosLeft(first.state)).toBe(1);
    expect(shownPenaltyMs(first.state, 2000)).toBe(6000);
    const second = playUndo(first.state);
    expect(second.outcome).toBe("buffered");
    expect(playUndo(second.state).outcome).toBe("nothingToUndo");

    const state = { ...deal.view, moveCount: 6 };
    const step = receiveUndo(second.state, { seq: 5, state, undoCount: 1, penaltyMs: 6000 });
    expect(step.state.history.state).toEqual(state);
    // The buffered undo goes out next.
    expect(step.send).toEqual([{ seq: 6 }]);
    expect(undosLeft(step.state)).toBe(0);
  });

  it("takes over the server's undo count and penalty on a rejection", () => {
    const undone = playUndo(playMove(start, [deal.quietMove]).state).state;
    const step = receiveRejection(undone, {
      seq: 1,
      reason: "nothingToUndo",
      state: deal.view,
      undoCount: 0,
      penaltyMs: 2000,
    });
    expect(step.outcome).toBe("rolledBack");
    expect(shownPenaltyMs(step.state, 2000)).toBe(2000);
    expect(undosLeft(step.state)).toBe(0);
  });
});
