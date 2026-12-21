import { applyMove, applyMoveToView, type Move, toVisibleState } from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import { dealWithQuietMove } from "../../testing/deals.ts";
import {
  fromServerState,
  MAX_BUFFERED_MOVES,
  playMove,
  receiveRejection,
  receiveReveal,
} from "./optimistic.ts";

const draw: Move = { type: "draw" };

describe("optimistic moves", () => {
  const deal = dealWithQuietMove();

  it("applies a move that reveals nothing at once and sends it with the state's moveCount", () => {
    const step = playMove(fromServerState(deal.view), deal.quietMove);
    expect(step.outcome).toBe("applied");
    expect(step.send).toEqual([{ seq: 0, move: deal.quietMove }]);
    expect(step.state.view).toEqual(applyMoveToView(deal.view, deal.quietMove));
    expect(step.state.unconfirmed).toEqual([{ seq: 0, move: deal.quietMove }]);
  });

  it("sends a revealing move at once but applies it only when its cards arrive", () => {
    const step = playMove(fromServerState(deal.view), draw);
    expect(step.outcome).toBe("awaitingReveal");
    expect(step.send).toEqual([{ seq: 0, move: draw }]);
    expect(step.state.view).toEqual(deal.view);
    expect(step.state.pendingReveal).toEqual({ seq: 0, move: draw, count: 1 });

    const result = applyMove(deal.game, draw);
    if (!result.ok) throw new Error(result.reason);
    const reveal = receiveReveal(step.state, { seq: 0, revealed: result.revealed });
    expect(reveal.outcome).toBe("applied");
    expect(reveal.state.view).toEqual(toVisibleState(result.state));
    expect(reveal.state.pendingReveal).toBeNull();
  });

  it("buffers moves while a reveal is pending and replays them in order", () => {
    let state = playMove(fromServerState(deal.view), draw).state;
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
    expect(reveal.state.view.waste).toHaveLength(1);
  });

  it("drops a buffered move that is no longer legal once the cards are known", () => {
    let state = playMove(fromServerState(deal.view), draw).state;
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
    let state = playMove(fromServerState(deal.view), draw).state;
    for (let index = 0; index < MAX_BUFFERED_MOVES; index++) state = playMove(state, draw).state;
    expect(playMove(state, draw).outcome).toBe("illegal");
  });

  it("refuses an illegal move without sending it", () => {
    const step = playMove(fromServerState(deal.view), { type: "recycle" });
    expect(step.outcome).toBe("illegal");
    expect(step.send).toEqual([]);
  });

  it("ignores a late or repeated reveal", () => {
    const pending = playMove(fromServerState(deal.view), draw).state;
    expect(receiveReveal(pending, { seq: 5, revealed: [] }).outcome).toBe("ignored");
    expect(receiveReveal(fromServerState(deal.view), { seq: 0, revealed: [] }).outcome).toBe(
      "ignored",
    );
  });

  it("reports a reveal whose cards do not fit as a desync", () => {
    const pending = playMove(fromServerState(deal.view), draw).state;
    expect(receiveReveal(pending, { seq: 0, revealed: [] }).outcome).toBe("desync");
  });

  it("confirms every earlier move when a later reveal arrives", () => {
    let state = playMove(fromServerState(deal.view), deal.quietMove).state;
    state = playMove(state, draw).state;
    expect(state.unconfirmed).toHaveLength(1);
    const quiet = applyMove(deal.game, deal.quietMove);
    if (!quiet.ok) throw new Error(quiet.reason);
    const drawn = applyMove(quiet.state, draw);
    if (!drawn.ok) throw new Error(drawn.reason);
    const reveal = receiveReveal(state, { seq: 1, revealed: drawn.revealed });
    expect(reveal.state.unconfirmed).toEqual([]);
    expect(reveal.state.view).toEqual(toVisibleState(drawn.state));
  });

  it("confirms a move that revealed nothing as soon as it is accepted", () => {
    const state = playMove(fromServerState(deal.view), deal.quietMove).state;
    const step = receiveReveal(state, { seq: 0, revealed: [] });
    expect(step.outcome).toBe("applied");
    expect(step.state).toEqual({ ...state, unconfirmed: [] });
  });

  it("rolls back to the server's state on a rejection and drops pending work", () => {
    let state = playMove(fromServerState(deal.view), deal.quietMove).state;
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
    expect(step.state).toEqual(fromServerState(deal.view));
  });

  it("ignores a rejection for a move it did not send since the last server state", () => {
    const state = playMove(fromServerState(deal.view), deal.quietMove).state;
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
