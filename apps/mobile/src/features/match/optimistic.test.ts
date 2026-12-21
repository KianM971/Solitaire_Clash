import { applyMove, applyMoveToView, type Move, toVisibleState } from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import { dealWithQuietMove } from "../../testing/deals.ts";
import {
  fromServerState,
  MAX_BUFFERED_ACTIONS,
  playMove,
  playUndo,
  receiveRejection,
  receiveReveal,
  receiveUndo,
  shownPenaltyMs,
  undosLeft,
} from "./optimistic.ts";

const draw: Move = { type: "draw" };

describe("optimistic moves", () => {
  const deal = dealWithQuietMove();
  const start = fromServerState({ state: deal.view, undoCount: 0, penaltyMs: 0 });

  it("applies a move that reveals nothing at once and sends it with the state's moveCount", () => {
    const step = playMove(start, deal.quietMove);
    expect(step.outcome).toBe("applied");
    expect(step.send).toEqual([{ seq: 0, move: deal.quietMove }]);
    expect(step.state.history.state).toEqual(applyMoveToView(deal.view, deal.quietMove));
    expect(step.state.unconfirmed).toEqual([{ seq: 0, move: deal.quietMove }]);
  });

  it("sends a revealing move at once but applies it only when its cards arrive", () => {
    const step = playMove(start, draw);
    expect(step.outcome).toBe("awaitingServer");
    expect(step.send).toEqual([{ seq: 0, move: draw }]);
    expect(step.state.history.state).toEqual(deal.view);
    expect(step.state.pendingReveal).toEqual({ seq: 0, move: draw, count: 1 });

    const result = applyMove(deal.game, draw);
    if (!result.ok) throw new Error(result.reason);
    const reveal = receiveReveal(step.state, { seq: 0, revealed: result.revealed });
    expect(reveal.outcome).toBe("applied");
    expect(reveal.state.history.state).toEqual(toVisibleState(result.state));
    expect(reveal.state.pendingReveal).toBeNull();
  });

  it("buffers moves while a reveal is pending and replays them in order", () => {
    let state = playMove(start, draw).state;
    const second = playMove(state, draw);
    expect(second.outcome).toBe("buffered");
    expect(second.send).toEqual([]);
    state = second.state;

    const first = applyMove(deal.game, draw);
    if (!first.ok) throw new Error(first.reason);
    const reveal = receiveReveal(state, { seq: 0, revealed: first.revealed });
    // The buffered draw is sent with the next seq and waits for its own card.
    expect(reveal.send).toEqual([{ seq: 1, move: draw }]);
    expect(reveal.state.pendingReveal).toEqual({ seq: 1, move: draw, count: 1 });
    expect(reveal.state.history.state.waste).toHaveLength(1);
  });

  it("drops a buffered move that is no longer legal once the cards are known", () => {
    let state = playMove(start, draw).state;
    // Buffered without a check: the stale view cannot say what is legal.
    state = playMove(state, { type: "recycle" }).state;
    const first = applyMove(deal.game, draw);
    if (!first.ok) throw new Error(first.reason);
    const reveal = receiveReveal(state, { seq: 0, revealed: first.revealed });
    // Recycling with cards left in the stock is illegal, so it is dropped, not sent.
    expect(reveal.send).toEqual([]);
    expect(reveal.state.buffered).toEqual([]);
  });

  it("caps the buffer", () => {
    let state = playMove(start, draw).state;
    for (let index = 0; index < MAX_BUFFERED_ACTIONS; index++) state = playMove(state, draw).state;
    expect(playMove(state, draw).outcome).toBe("illegal");
  });

  it("refuses an illegal move without sending it", () => {
    const step = playMove(start, { type: "recycle" });
    expect(step.outcome).toBe("illegal");
    expect(step.send).toEqual([]);
  });

  it("ignores a late or repeated reveal", () => {
    const pending = playMove(start, draw).state;
    expect(receiveReveal(pending, { seq: 5, revealed: [] }).outcome).toBe("ignored");
    expect(receiveReveal(start, { seq: 0, revealed: [] }).outcome).toBe("ignored");
  });

  it("reports a reveal whose cards do not fit as a desync", () => {
    const pending = playMove(start, draw).state;
    expect(receiveReveal(pending, { seq: 0, revealed: [] }).outcome).toBe("desync");
  });

  it("confirms every earlier move when a later reveal arrives", () => {
    let state = playMove(start, deal.quietMove).state;
    state = playMove(state, draw).state;
    expect(state.unconfirmed).toHaveLength(1);
    const quiet = applyMove(deal.game, deal.quietMove);
    if (!quiet.ok) throw new Error(quiet.reason);
    const drawn = applyMove(quiet.state, draw);
    if (!drawn.ok) throw new Error(drawn.reason);
    const reveal = receiveReveal(state, { seq: 1, revealed: drawn.revealed });
    expect(reveal.state.unconfirmed).toEqual([]);
    expect(reveal.state.history.state).toEqual(toVisibleState(drawn.state));
  });

  it("confirms a move that revealed nothing as soon as it is accepted", () => {
    const state = playMove(start, deal.quietMove).state;
    const step = receiveReveal(state, { seq: 0, revealed: [] });
    expect(step.outcome).toBe("applied");
    expect(step.state).toEqual({ ...state, unconfirmed: [], sentSeqs: [] });
  });

  it("rolls back to the server's state on a rejection and drops pending work", () => {
    let state = playMove(start, deal.quietMove).state;
    state = playMove(state, draw).state;
    state = playMove(state, draw).state;
    const step = receiveRejection(state, {
      seq: 0,
      reason: "doesNotFit",
      state: deal.view,
      undoCount: 0,
      penaltyMs: 0,
    });
    expect(step.outcome).toBe("rolledBack");
    expect(step.state).toEqual(start);
  });

  it("ignores a rejection for a move it did not send since the last server state", () => {
    const state = playMove(start, deal.quietMove).state;
    const step = receiveRejection(state, {
      seq: 7,
      reason: "doesNotFit",
      state: deal.view,
      undoCount: 0,
      penaltyMs: 0,
    });
    expect(step.outcome).toBe("ignored");
    expect(step.state).toBe(state);
  });
});

describe("optimistic undo", () => {
  const deal = dealWithQuietMove();
  const start = fromServerState({ state: deal.view, undoCount: 0, penaltyMs: 0 });

  it("goes back at once, uses up a seq and counts the penalty before the server answers", () => {
    const moved = playMove(start, deal.quietMove).state;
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

  it("undoes a draw once its card has arrived", () => {
    const waiting = playUndo(playMove(start, draw).state);
    expect(waiting.outcome).toBe("buffered");
    expect(undosLeft(waiting.state)).toBe(0);
    const drawn = applyMove(deal.game, draw);
    if (!drawn.ok) throw new Error(drawn.reason);
    const step = receiveReveal(waiting.state, { seq: 0, revealed: drawn.revealed });
    expect(step.send).toEqual([{ seq: 1 }]);
    expect(step.state.history.state).toEqual({ ...deal.view, moveCount: 2 });
  });

  it("drops a move that is only buffered, without asking the server", () => {
    const buffered = playMove(playMove(start, draw).state, draw).state;
    const step = playUndo(buffered);
    expect(step.outcome).toBe("applied");
    expect(step.send).toEqual([]);
    expect(step.state.buffered).toEqual([]);
    expect(step.state.pendingReveal).not.toBeNull();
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
    const undone = playUndo(playMove(start, deal.quietMove).state).state;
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
