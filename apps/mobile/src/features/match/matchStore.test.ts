import {
  applyMoveToView,
  isPending,
  MATCH_RULES,
  type MatchEndMessage,
  type MatchSnapshot,
  type Move,
  NO_TRANSFORM,
  type RewardGrantedEvent,
  type ServerMessages,
} from "@solitaire-clash/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ConnectOptions, connectToMatch } from "../../net/connect.ts";
import type { MatchTransport } from "../../net/transport.ts";
import { dealWithQuietMove, seedNumber } from "../../testing/deals.ts";
import { createMatchClient } from "./matchStore.ts";

const LATENCY = 50;
const ROUND_TRIP = 2 * LATENCY;
const START_DELAY = 1000;
const GRACE = 5000;
const OFFSET = 4321;
const draw: Move = { type: "draw" };

type FakeOptions = NonNullable<ConnectOptions["fake"]>;

function setup(options: FakeOptions = {}) {
  const logged: { message: string; payload: unknown }[] = [];
  const fake: FakeOptions = {
    ...options,
    server: {
      seed: seedNumber(1),
      transform: NO_TRANSFORM,
      matchmakingDelayMs: 100,
      startDelayMs: START_DELAY,
      reconnectGraceMs: GRACE,
      serverClockOffsetMs: OFFSET,
      timeLimitMs: null,
      ...options.server,
      bot: { enabled: false, ...options.server?.bot },
    },
    link: { latencyMs: LATENCY, jitterMs: 0, ...options.link },
  };
  const { transport, dev } = connectToMatch({ target: { kind: "fake" }, fake });
  if (dev === null) throw new Error("Expected the fake server");
  const client = createMatchClient(transport, {
    log: (message, payload) => logged.push({ message, payload }),
  });
  const state = () => client.store.getState();
  const view = () => {
    const game = state().game;
    if (game === null) throw new Error("No game");
    return game.history.state;
  };
  const start = () => {
    client.findMatch({ mode: "ranked" });
    vi.advanceTimersByTime(LATENCY + 100 + LATENCY + START_DELAY);
    expect(state().phase).toBe("playing");
  };
  return { client, transport, dev, state, view, start, logged };
}

const PLAYER = { displayName: "P", rating: null, title: null, isGhost: false };
const SNAPSHOT: MatchSnapshot = {
  matchId: "m",
  mode: "friend",
  format: "single",
  series: null,
  rules: MATCH_RULES.friend,
  you: { ...PLAYER, playerId: "a" },
  opponents: [{ ...PLAYER, playerId: "b" }],
  progress: [],
  state: dealWithQuietMove().view,
  undoCount: 0,
  penaltyMs: 0,
  startsAt: 0,
  endsAt: null,
  result: null,
};
const RESULT: MatchEndMessage = {
  matchId: "m",
  series: null,
  winnerId: "a",
  reason: "timeout",
  forfeit: null,
  endedAt: 0,
  standings: [],
  rating: null,
};
const reward = (more: Partial<RewardGrantedEvent> = {}): RewardGrantedEvent => ({
  type: "rewardGranted",
  id: "r1",
  createdAt: 0,
  reason: "matchPlayed",
  matchId: "m",
  changes: [
    { currency: "coins", amount: 50 },
    { currency: "xp", amount: 20 },
  ],
  items: [],
  balances: { coins: 550, gems: 0, xp: 20 },
  ...more,
});

/** For what the real server does and the fake one does not: here the test speaks for the server. */
function scripted() {
  const handlers = new Map<string, (payload: never) => void>();
  const logged: unknown[] = [];
  let changeStatus: (status: "connected" | "reconnecting") => void = () => {};
  const transport: MatchTransport = {
    status: "connected",
    failure: null,
    send: () => {},
    onMessage: (name, handler) => {
      handlers.set(name, handler as (payload: never) => void);
      return () => {};
    },
    onStatusChange: (handler) => {
      changeStatus = handler;
      return () => {};
    },
    leave: () => {},
  };
  const client = createMatchClient(transport, { log: (_, payload) => logged.push(payload) });
  client.waitForMatch();
  const receive = <K extends keyof ServerMessages>(name: K, payload: ServerMessages[K]) =>
    handlers.get(name)?.(payload as never);
  return {
    client,
    receive,
    logged,
    changeStatus: (status: "connected" | "reconnecting") => changeStatus(status),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("match client", () => {
  it("searches, then shows the snapshot", () => {
    const match = setup();
    match.client.findMatch({ mode: "ranked" });
    expect(match.state().phase).toBe("searching");
    vi.advanceTimersByTime(LATENCY + 100 + LATENCY);
    expect(match.state().phase).toBe("playing");
    expect(match.state().info?.opponents).toHaveLength(1);
    expect(match.view().moveCount).toBe(0);
  });

  it("measures the clock offset and round trip from clockSync", () => {
    const match = setup();
    match.start();
    expect(match.state().clock).toEqual({ offsetMs: OFFSET, roundTripMs: ROUND_TRIP });
    expect(match.client.serverNow()).toBe(Date.now() + OFFSET);
  });

  it("refuses moves before startsAt in server time", () => {
    const match = setup();
    match.client.findMatch({ mode: "ranked" });
    vi.advanceTimersByTime(LATENCY + 100 + LATENCY + ROUND_TRIP);
    expect(match.client.play(draw)).toBe("notRunning");
  });

  it("shows a quiet move at once, before the server has it", () => {
    const deal = dealWithQuietMove();
    const match = setup({ server: { seed: deal.seed } });
    match.start();
    expect(match.client.play(deal.quietMove)).toBe("applied");
    expect(match.view()).toEqual(applyMoveToView(deal.view, deal.quietMove));
    expect(match.state().game?.unconfirmed).toHaveLength(1);
  });

  it("shows draws at once and fills in their cards when moveAccepted arrives", () => {
    const match = setup();
    match.start();
    const stock = match.view().stockCount;
    expect(match.client.play(draw)).toBe("applied");
    expect(match.client.play(draw)).toBe("applied");
    expect(match.view().stockCount).toBe(stock - 2);
    expect(match.view().waste.map(isPending)).toEqual([true, true]);
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.view().waste.map(isPending)).toEqual([false, false]);
    expect(match.state().game?.unconfirmed).toEqual([]);
  });

  it("rolls back to the server's state on a rejection", () => {
    const deal = dealWithQuietMove();
    const match = setup({ server: { seed: deal.seed } });
    match.start();
    match.dev.rejectNextMove();
    match.client.play(deal.quietMove);
    match.client.play(draw);
    expect(match.view().moveCount).toBe(2);
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.view()).toEqual(deal.view);
    expect(match.state().game?.unconfirmed).toEqual([]);
    expect(match.state().lastRejection).toEqual({ id: 1, seq: 0, reason: "doesNotFit" });
    // The draw sent after the rejected move had the wrong seq, so the server ignored it.
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.view()).toEqual(deal.view);
    // Play goes on from the server's state.
    expect(match.client.play(draw)).toBe("applied");
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.view().waste).toHaveLength(1);
  });

  it("shows a banner state while disconnected, then restores from the snapshot", () => {
    const match = setup();
    match.start();
    match.client.play(draw);
    match.dev.dropConnection(1000); // the draw is lost in flight
    expect(match.state().connection).toBe("reconnecting");
    expect(match.client.play(draw)).toBe("notRunning");
    vi.advanceTimersByTime(1000);
    expect(match.state().connection).toBe("connected");
    expect(match.state().restoring).toBe(true);
    expect(match.client.play(draw)).toBe("notRunning");
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.state().restoring).toBe(false);
    expect(match.view().moveCount).toBe(0);
    expect(match.client.play(draw)).toBe("applied");
  });

  it("tracks the opponent's progress and connection", () => {
    const match = setup({
      server: { bot: { enabled: true, moveIntervalMs: 300, moveJitterMs: 0 } },
    });
    match.start();
    vi.advanceTimersByTime(3000);
    const before = match.state().progress[0];
    expect(before?.connected).toBe(true);
    match.dev.dropOpponent(1000);
    vi.advanceTimersByTime(LATENCY);
    expect(match.state().progress[0]?.connected).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(match.state().progress[0]?.connected).toBe(true);
    expect(match.state().progress).toHaveLength(1);
  });

  it("shows the server's timeout verdict", () => {
    const match = setup({ server: { timeLimitMs: 10_000 } });
    match.start();
    expect(match.state().info?.endsAt).toBe((match.state().info?.startsAt ?? 0) + 10_000);
    vi.advanceTimersByTime(10_000 + LATENCY);
    expect(match.state().phase).toBe("ended");
    expect(match.state().outcome).toBe("draw");
    expect(match.state().result).toMatchObject({ reason: "timeout", winnerId: null });
    expect(match.client.play(draw)).toBe("notRunning");
  });

  it("shows a forfeit loss after staying away past the grace period", () => {
    const match = setup();
    match.start();
    match.dev.dropConnection(GRACE + 1000);
    vi.advanceTimersByTime(GRACE + 1000 + ROUND_TRIP);
    expect(match.state().phase).toBe("ended");
    expect(match.state().outcome).toBe("loss");
    expect(match.state().result).toMatchObject({ reason: "forfeit" });
    expect(match.state().restoring).toBe(false);
  });

  it("shows a forfeit win when the opponent does not come back", () => {
    const match = setup();
    match.start();
    match.dev.dropOpponent(GRACE + 1000);
    vi.advanceTimersByTime(GRACE + LATENCY);
    expect(match.state().outcome).toBe("win");
    expect(match.state().result?.rating).toEqual({
      before: 1500,
      after: 1512,
      placementMatchesLeft: 0,
    });
  });

  it("keeps the match's reward as sent, without balances", () => {
    const match = setup();
    match.start();
    match.dev.forceTimeout();
    vi.advanceTimersByTime(LATENCY);
    const id = `${match.state().info?.matchId}-reward`;
    // A draw, because nobody has a card on the foundations.
    const changes = [
      { currency: "coins", amount: 25 },
      { currency: "xp", amount: 15 },
    ];
    expect(match.state().rewards).toEqual([{ id, changes }]);
    expect(match.logged).toEqual([]);
    expect(JSON.stringify(match.state())).not.toMatch(/balances/);
  });

  it("takes only this match's rewards, each once, also after a reconnect", () => {
    const { client, receive, changeStatus, logged } = scripted();
    const rewards = () => client.store.getState().rewards;
    receive("economyEvent", reward());
    expect(rewards()).toEqual([]); // No match yet.
    receive("matchFound", SNAPSHOT);
    receive("matchEnd", RESULT);
    expect(client.store.getState()).toMatchObject({ outcome: "win", rewards: [] });

    receive("economyEvent", reward({ id: "other", matchId: "another match" }));
    receive("economyEvent", reward({ id: "daily", matchId: null, reason: "streak" }));
    receive("economyEvent", { ...reward(), type: "payout", matchId: "m", tableId: "t" });
    expect(rewards()).toEqual([]);
    expect(logged).toHaveLength(4);

    const paid = [{ id: "r1", changes: reward().changes }];
    receive("economyEvent", reward());
    receive("economyEvent", reward());
    expect(rewards()).toEqual(paid);

    changeStatus("reconnecting");
    changeStatus("connected");
    receive("matchFound", SNAPSHOT);
    receive("reconnect", { ...SNAPSHOT, result: RESULT });
    receive("economyEvent", reward());
    expect(rewards()).toEqual(paid);
    expect(client.store.getState().phase).toBe("ended");

    receive("economyEvent", reward({ id: "r2", reason: "rankUp" }));
    expect(rewards().map(({ id }) => id)).toEqual(["r1", "r2"]);
    client.dispose();
  });

  it("undoes at once and shows the Ranked penalty on the player's own clock", () => {
    const deal = dealWithQuietMove();
    const match = setup({ server: { seed: deal.seed } });
    match.start();
    expect(match.state().info?.rules).toMatchObject({ undo: true, undoPenaltyMs: 2000 });
    expect(match.client.undo()).toBe("nothingToUndo");
    match.client.play(deal.quietMove);
    expect(match.client.undo()).toBe("applied");
    expect(match.view()).toEqual({ ...deal.view, moveCount: 2 });
    expect(match.client.ownNow()).toBe(match.client.serverNow() + 2000);
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.state().game).toMatchObject({ penaltyMs: 2000, unconfirmed: [] });
    expect(match.client.ownNow()).toBe(match.client.serverNow() + 2000);
    expect(match.state().lastRejection).toBeNull();
    // Play goes on with the next number.
    match.client.play(deal.quietMove);
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.view()).toEqual({ ...applyMoveToView(deal.view, deal.quietMove), moveCount: 3 });
    expect(match.state().game?.unconfirmed).toEqual([]);
  });

  it("can still undo after a reconnect, from the server's undoCount", () => {
    const deal = dealWithQuietMove();
    const match = setup({ server: { seed: deal.seed } });
    match.start();
    match.client.play(deal.quietMove);
    vi.advanceTimersByTime(ROUND_TRIP);
    match.dev.dropConnection(1000);
    vi.advanceTimersByTime(1000 + ROUND_TRIP);
    expect(match.state().game?.earlierUndos).toBe(1);
    expect(match.client.undo()).toBe("awaitingServer");
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.view()).toEqual({ ...deal.view, moveCount: 2 });
    expect(match.client.undo()).toBe("nothingToUndo");
  });

  it("rolls back when the server says there is nothing to undo", () => {
    const deal = dealWithQuietMove();
    const match = setup({ server: { seed: deal.seed } });
    match.start();
    match.client.play(deal.quietMove);
    vi.advanceTimersByTime(ROUND_TRIP);
    match.dev.rejectNextMove();
    match.client.undo();
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.state().lastRejection?.reason).toBe("nothingToUndo");
    expect(match.view()).toEqual(applyMoveToView(deal.view, deal.quietMove));
    expect(match.client.ownNow()).toBe(match.client.serverNow());
  });

  it("plays on after the opponent cleared, until the player's own clock gets there", () => {
    const deal = dealWithQuietMove();
    const match = setup({ server: { seed: deal.seed } });
    match.start();
    match.dev.clearOpponent(10_000);
    vi.advanceTimersByTime(LATENCY);
    const clearedAt = match.state().progress[0]?.clearedAt ?? 0;
    expect(clearedAt - match.client.ownNow()).toBe(10_000 - LATENCY);
    expect(match.state().phase).toBe("playing");
    // The undo penalty leaves two seconds less.
    match.client.play(deal.quietMove);
    match.client.undo();
    vi.advanceTimersByTime(8000 - LATENCY - 1);
    expect(match.state().phase).toBe("playing");
    vi.advanceTimersByTime(1 + LATENCY);
    expect(match.state().phase).toBe("ended");
    expect(match.state().outcome).toBe("loss");
    expect(match.state().result?.reason).toBe("cleared");
  });

  it("stops the player's game when the server says it is finished", () => {
    const deal = dealWithQuietMove();
    const match = setup({ server: { seed: deal.seed, timeLimitMs: 10_000 } });
    match.start();
    match.client.play(deal.quietMove);
    match.client.undo();
    vi.advanceTimersByTime(8500); // own clock: 10.5 s, opponent's: 8.5 s
    expect(match.state().phase).toBe("playing");
    match.client.play(deal.quietMove);
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.state().lastRejection?.reason).toBe("finished");
    expect(match.state().finished).toBe(true);
    expect(match.client.play(draw)).toBe("notRunning");
    expect(match.client.undo()).toBe("notRunning");
    vi.advanceTimersByTime(1500 + LATENCY);
    expect(match.state().phase).toBe("ended");
  });

  it("resigns: the server answers with the result and the connection stays", () => {
    const match = setup();
    expect(match.client.resign(match.state().info?.matchId ?? "")).toBe(false);
    match.start();
    expect(match.client.resign(match.state().info?.matchId ?? "")).toBe(true);
    vi.advanceTimersByTime(ROUND_TRIP);
    expect(match.state().outcome).toBe("loss");
    const you = match.state().info?.you.playerId;
    expect(match.state().result).toMatchObject({
      reason: "forfeit",
      forfeit: { playerId: you, kind: "quit" },
    });
    expect(match.state().connection).toBe("connected");
    expect(match.client.resign(match.state().info?.matchId ?? "")).toBe(false);
  });

  it("does not start over when the server repeats matchFound after a reconnect", () => {
    const { client, receive, changeStatus } = scripted();
    receive("matchFound", SNAPSHOT);
    expect(client.store.getState().phase).toBe("playing");
    changeStatus("reconnecting");
    changeStatus("connected");
    receive("matchFound", SNAPSHOT);
    expect(client.store.getState().restoring).toBe(true);
    expect(client.play(draw)).toBe("notRunning");
    receive("reconnect", SNAPSHOT);
    expect(client.play(draw)).toBe("applied");
    client.dispose();
  });

  it("closes the connection on leave", () => {
    const match = setup();
    match.start();
    match.client.leave();
    expect(match.transport.status).toBe("closed");
  });

  it("never holds the seed or a hidden card", () => {
    const seed = seedNumber(9);
    const match = setup({ server: { seed, bot: { enabled: true, moveIntervalMs: 200 } } });
    match.start();
    for (let step = 0; step < 40; step++) {
      match.client.play(match.view().stockCount > 0 ? draw : { type: "recycle" });
      vi.advanceTimersByTime(ROUND_TRIP);
      const text = JSON.stringify(match.state());
      expect(text).not.toContain(seed);
      expect(text).not.toMatch(/faceDown"?:\s*\[/);
      expect(text).not.toMatch(/"stock":/);
    }
  });
});
