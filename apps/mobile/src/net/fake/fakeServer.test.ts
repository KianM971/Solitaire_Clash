import {
  applyMove,
  type Card,
  createDeal,
  createGame,
  legalMoves,
  type Move,
  NO_TRANSFORM,
  revealCount,
  type ServerMessages,
  toVisibleState,
  type VisibleState,
} from "@solitaire-clash/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ratingChange } from "../../features/rating/ratingChange.ts";
import { clearingGame, dealWithQuietMove, seedNumber } from "../../testing/deals.ts";
import type { DevRating } from "../transport.ts";
import { chooseBotMove } from "./bot.ts";
import { BOT_ID, HUMAN_ID } from "./fakeServer.ts";
import { createFakeConnection, type FakeConnectionOptions } from "./fakeTransport.ts";

type Received = {
  [K in keyof ServerMessages]: { name: K; payload: ServerMessages[K] };
}[keyof ServerMessages];

const LATENCY = 50;
const START_DELAY = 1000;

/** A raw client on the fake transport that records everything it receives. */
function setup(options: FakeConnectionOptions = {}) {
  const sent: { name: keyof ServerMessages; payload: unknown }[] = [];
  const connection = createFakeConnection({
    ...options,
    server: {
      seed: seedNumber(1),
      transform: NO_TRANSFORM,
      matchmakingDelayMs: 100,
      startDelayMs: START_DELAY,
      reconnectGraceMs: 5000,
      timeLimitMs: null,
      ...options.server,
      bot: { enabled: false, ...options.server?.bot },
    },
    link: { latencyMs: LATENCY, jitterMs: 0, ...options.link },
    onServerSend: (name, payload) => {
      sent.push({ name, payload });
      options.onServerSend?.(name, payload);
    },
  });
  const received: Received[] = [];
  const names: (keyof ServerMessages)[] = [
    "matchFound",
    "moveRejected",
    "moveAccepted",
    "undoAccepted",
    "opponentProgress",
    "clockSync",
    "powerUpUsed",
    "matchEnd",
    "reconnect",
    "economyEvent",
  ];
  for (const name of names) {
    connection.transport.onMessage(name, (payload) => {
      received.push({ name, payload } as Received);
    });
  }
  const last = <K extends keyof ServerMessages>(name: K): ServerMessages[K] | undefined =>
    received.findLast((entry) => entry.name === name)?.payload as ServerMessages[K] | undefined;
  const startMatch = () => {
    connection.transport.send("joinQueue", { mode: "ranked" });
    vi.advanceTimersByTime(LATENCY + 100 + LATENCY);
    const found = last("matchFound");
    if (found === undefined) throw new Error("No matchFound");
    vi.advanceTimersByTime(START_DELAY);
    return found;
  };
  /** Sends a move and waits one round trip. */
  const move = (seq: number, value: Move) => {
    connection.transport.send("move", { seq, move: value });
    vi.advanceTimersByTime(2 * LATENCY);
  };
  const undo = (seq: number) => {
    connection.transport.send("undo", { seq });
    vi.advanceTimersByTime(2 * LATENCY);
  };
  return { ...connection, sent, received, last, startMatch, move, undo };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("fake server: match start", () => {
  it("answers joinQueue with a snapshot of the visible state only", () => {
    const client = setup();
    const found = client.startMatch();
    const game = createGame(createDeal(seedNumber(1)));
    expect(found.state).toEqual(toVisibleState(game));
    expect(found.you.playerId).toBe(HUMAN_ID);
    expect(found.opponents.map((player) => player.playerId)).toEqual([BOT_ID]);
    expect(found.progress[0]?.board.foundationCount).toBe(0);
    expect(found.endsAt).toBeNull();
    expect(found.startsAt).toBeGreaterThan(Date.now() - START_DELAY);
  });

  it("sets endsAt from the time limit", () => {
    const client = setup({ server: { timeLimitMs: 60_000 } });
    const found = client.startMatch();
    expect(found.endsAt).toBe(found.startsAt + 60_000);
  });

  it("labels a ghost opponent", () => {
    const client = setup({ server: { bot: { isGhost: true } } });
    expect(client.startMatch().opponents[0]?.isGhost).toBe(true);
  });

  it("rejects moves before startsAt as matchNotRunning", () => {
    const client = setup();
    client.transport.send("joinQueue", { mode: "ranked" });
    vi.advanceTimersByTime(LATENCY + 100 + LATENCY);
    client.move(0, { type: "draw" });
    expect(client.last("moveRejected")).toMatchObject({ seq: 0, reason: "matchNotRunning" });
  });
});

describe("fake server: moves", () => {
  it("answers a draw with the revealed card", () => {
    const client = setup();
    const found = client.startMatch();
    client.move(0, { type: "draw" });
    const reveal = client.last("moveAccepted");
    expect(reveal?.seq).toBe(0);
    expect(reveal?.revealed).toHaveLength(revealCount(found.state, { type: "draw" }));
  });

  it("also answers an accepted move that reveals nothing", () => {
    const deal = dealWithQuietMove();
    const client = setup({ server: { seed: deal.seed } });
    client.startMatch();
    client.move(0, deal.quietMove);
    expect(client.last("moveAccepted")).toEqual({ seq: 0, revealed: [] });
    expect(client.server.fullStateForTests()?.moveCount).toBe(1);
  });

  it("rejects an illegal move with the engine's reason and the real state", () => {
    const client = setup();
    const found = client.startMatch();
    client.move(0, { type: "recycle" });
    expect(client.last("moveRejected")).toEqual({
      seq: 0,
      reason: "stockNotEmpty",
      state: found.state,
      undoCount: 0,
      penaltyMs: 0,
    });
  });

  it("rejects a malformed move", () => {
    const client = setup();
    client.startMatch();
    client.move(0, { type: "teleport" } as unknown as Move);
    expect(client.last("moveRejected")?.reason).toBe("malformed");
  });

  it("ignores moves with the wrong seq, so duplicates and late moves do nothing", () => {
    const client = setup();
    client.startMatch();
    client.move(0, { type: "draw" });
    const before = client.received.length;
    client.move(0, { type: "draw" }); // sent twice
    client.move(5, { type: "draw" }); // from the future
    expect(client.received.length).toBe(before);
    expect(client.server.fullStateForTests()?.moveCount).toBe(1);
  });

  it("rejects the next acceptable move when the dev hook asks", () => {
    const client = setup();
    const found = client.startMatch();
    client.dev.rejectNextMove();
    client.move(0, { type: "draw" });
    expect(client.last("moveRejected")).toEqual({
      seq: 0,
      reason: "doesNotFit",
      state: found.state,
      undoCount: 0,
      penaltyMs: 0,
    });
    client.move(0, { type: "draw" });
    expect(client.last("moveAccepted")?.seq).toBe(0);
  });

  it("answers clockSync with server time", () => {
    const client = setup({ server: { serverClockOffsetMs: 4321 } });
    const sentAt = Date.now();
    client.transport.send("clockSync", { clientSentAt: sentAt });
    vi.advanceTimersByTime(2 * LATENCY);
    expect(client.last("clockSync")).toEqual({
      clientSentAt: sentAt,
      serverTime: sentAt + LATENCY + 4321,
    });
  });

  it("keeps message order despite jitter", () => {
    const client = setup({ link: { jitterMs: 200 } });
    for (let index = 0; index < 20; index++) {
      client.transport.send("clockSync", { clientSentAt: index });
    }
    vi.advanceTimersByTime(1000);
    const echoes = client.received
      .filter((entry) => entry.name === "clockSync")
      .map((entry) => (entry.payload as ServerMessages["clockSync"]).clientSentAt);
    expect(echoes).toEqual([...echoes].sort((a, b) => a - b));
  });
});

describe("fake server: undo", () => {
  it("goes back to the deal, uses up a seq and adds the Ranked penalty", () => {
    const client = setup();
    const found = client.startMatch();
    client.move(0, { type: "draw" });
    client.undo(1);
    expect(client.last("undoAccepted")).toEqual({
      seq: 1,
      state: { ...found.state, moveCount: 2 },
      undoCount: 0,
      penaltyMs: 2000,
    });
    client.undo(1); // sent twice
    expect(client.last("moveRejected")).toBeUndefined();
    client.undo(2);
    expect(client.last("moveRejected")).toMatchObject({ seq: 2, reason: "nothingToUndo" });
  });

  it("costs nothing in a friend match", () => {
    const client = setup({ server: { mode: "friend" } });
    client.startMatch();
    client.move(0, { type: "draw" });
    client.undo(1);
    expect(client.last("undoAccepted")?.penaltyMs).toBe(0);
  });

  it("lets a human who cleared with a penalty lose to a faster clock, and win otherwise", () => {
    const { seed, moves } = clearingGame();
    for (const undoFirst of [false, true]) {
      const client = setup({ server: { seed } });
      client.startMatch();
      let seq = 0;
      if (undoFirst) {
        client.move(seq++, { type: "draw" });
        client.undo(seq++);
      }
      for (const move of moves) client.move(seq++, move);
      if (!undoFirst) {
        expect(client.last("matchEnd")).toMatchObject({ winnerId: HUMAN_ID, reason: "cleared" });
        continue;
      }
      expect(client.last("matchEnd")).toBeUndefined();
      client.move(seq, { type: "draw" });
      expect(client.last("moveRejected")?.reason).toBe("finished");
      client.dev.clearOpponent(0); // within two seconds of the human
      vi.advanceTimersByTime(LATENCY);
      expect(client.last("matchEnd")).toMatchObject({ winnerId: BOT_ID, reason: "cleared" });
      expect(client.last("matchEnd")?.standings[0]).toMatchObject({ penaltyMs: 2000 });
    }
  });

  it("lets a player leave without a forfeit once they have cleared", () => {
    const { seed, moves } = clearingGame();
    const client = setup({ server: { seed } });
    client.startMatch();
    client.move(0, { type: "draw" });
    client.undo(1);
    moves.forEach((move, index) => {
      client.move(index + 2, move);
    });
    client.transport.leave();
    expect(client.server.resultForTests()).toBeNull();
  });
});

describe("fake server: opponent", () => {
  it("plays the same deal and sends only its board shape", () => {
    const client = setup({
      server: { bot: { enabled: true, moveIntervalMs: 500, moveJitterMs: 0 } },
    });
    client.startMatch();
    vi.advanceTimersByTime(5000);
    const updates = client.received.filter((entry) => entry.name === "opponentProgress");
    expect(updates.length).toBeGreaterThan(3);
    for (const update of updates) {
      const progress = update.payload as ServerMessages["opponentProgress"];
      expect(Object.keys(progress).sort()).toEqual([
        "board",
        "clearedAt",
        "connected",
        "graceEndsAt",
        "playerId",
      ]);
      expect(Object.keys(progress.board).sort()).toEqual(["faceDownCounts", "foundationCount"]);
      expect(JSON.stringify(progress)).not.toMatch(/suit|rank/);
    }
  });

  it("reports the opponent's connection and forfeits it after the grace period", () => {
    const client = setup();
    client.startMatch();
    client.dev.dropOpponent(1000);
    vi.advanceTimersByTime(LATENCY);
    expect(client.last("opponentProgress")?.connected).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(client.last("opponentProgress")?.connected).toBe(true);

    client.dev.dropOpponent(60_000);
    vi.advanceTimersByTime(5000 + LATENCY);
    expect(client.last("matchEnd")).toMatchObject({ winnerId: HUMAN_ID, reason: "forfeit" });
  });

  it("the bot only ever picks legal moves", () => {
    let game = createGame(createDeal(seedNumber(3)));
    const memory = { idleRecycles: 0 };
    for (let step = 0; step < 500; step++) {
      const move = chooseBotMove(toVisibleState(game), memory);
      if (move === null) break;
      const result = applyMove(game, move);
      expect(result.ok).toBe(true);
      if (!result.ok) break;
      game = result.state;
    }
  });
});

describe("fake server: match end", () => {
  it("ends the match when the bot clears or stalls, with a made-up rating change", () => {
    const client = setup({
      server: { bot: { enabled: true, moveIntervalMs: 200, moveJitterMs: 0 } },
    });
    client.startMatch();
    vi.advanceTimersByTime(200 * 600);
    if (client.last("matchEnd") === undefined) {
      // The bot is no solver and may get stuck; then only the clock can end the match.
      client.dev.forceTimeout();
      vi.advanceTimersByTime(LATENCY);
    }
    const end = client.last("matchEnd");
    if (end?.reason === "cleared") expect(end.winnerId).toBe(BOT_ID);
    else expect(end?.reason).toBe("timeout");
    expect(end?.rating?.before).toBe(1500);
  });

  it("decides a timeout by foundation cards, then by who got there first (§2.9)", () => {
    // Find a deal with an ace the human can play at once.
    let seed = seedNumber(1);
    let aceMove: Move | undefined;
    for (let number = 1; number < 500 && aceMove === undefined; number++) {
      seed = seedNumber(number);
      const view = toVisibleState(createGame(createDeal(seed)));
      aceMove = legalMoves(view).find((move) => move.type === "tableauToFoundation");
    }
    if (aceMove === undefined) throw new Error("No deal with an opening ace");

    const client = setup({ server: { seed, timeLimitMs: 10_000 } });
    client.startMatch();
    client.move(0, aceMove);
    vi.advanceTimersByTime(10_000);
    expect(client.last("matchEnd")).toMatchObject({ winnerId: HUMAN_ID, reason: "timeout" });
  });

  it("calls a timeout without foundation cards a draw", () => {
    const client = setup({ server: { timeLimitMs: 10_000 } });
    client.startMatch();
    vi.advanceTimersByTime(10_000 + LATENCY);
    expect(client.last("matchEnd")).toMatchObject({ winnerId: null, reason: "timeout" });
    expect(client.last("matchEnd")?.rating).toEqual({
      before: 1500,
      after: 1500,
      placementMatchesLeft: 0,
    });
  });

  it("forces a timeout on request, even without a time limit", () => {
    const client = setup();
    client.startMatch();
    client.dev.forceTimeout();
    vi.advanceTimersByTime(LATENCY);
    expect(client.last("matchEnd")?.reason).toBe("timeout");
    expect(client.last("economyEvent")?.type).toBe("rewardGranted");
  });

  it("rejects moves after the match ended", () => {
    const client = setup();
    client.startMatch();
    client.dev.forceTimeout();
    client.move(0, { type: "draw" });
    expect(client.last("moveRejected")?.reason).toBe("matchNotRunning");
  });

  it("can play placement matches, a promotion and a demotion", () => {
    const lose = (rating: DevRating) => {
      const client = setup();
      client.startMatch();
      client.dev.setRating(rating);
      client.transport.send("resign", {});
      vi.advanceTimersByTime(2 * LATENCY);
      return client.last("matchEnd")?.rating;
    };
    expect(lose("placement")).toEqual({ before: null, after: null, placementMatchesLeft: 3 });
    expect(lose("lastPlacement")).toEqual({ before: null, after: 1488, placementMatchesLeft: 0 });
    expect(ratingChange(lose("beforeDemotion") ?? null)?.kind).toBe("down");

    const client = setup();
    client.startMatch();
    client.dev.setRating("beforePromotion");
    client.dev.dropOpponent(60_000);
    vi.advanceTimersByTime(5000 + LATENCY);
    expect(ratingChange(client.last("matchEnd")?.rating ?? null)?.kind).toBe("up");
  });

  it("gives no rating in an unrated mode", () => {
    const client = setup({ server: { mode: "casual" } });
    client.startMatch();
    client.dev.forceTimeout();
    vi.advanceTimersByTime(LATENCY);
    expect(client.last("matchEnd")?.rating).toBeNull();
  });

  it("counts leaving a running match as a forfeit", () => {
    const client = setup();
    client.startMatch();
    client.transport.leave();
    expect(client.transport.status).toBe("closed");
    expect(client.server.resultForTests()).toMatchObject({ winnerId: BOT_ID, reason: "forfeit" });
  });
});

describe("fake server: reconnect", () => {
  it("loses messages in flight while the connection is down", () => {
    const client = setup();
    client.startMatch();
    client.transport.send("move", { seq: 0, move: { type: "draw" } });
    client.dev.dropConnection(1000);
    expect(client.transport.status).toBe("reconnecting");
    vi.advanceTimersByTime(1000);
    expect(client.transport.status).toBe("connected");
    expect(client.server.fullStateForTests()?.moveCount).toBe(0);
  });

  it("answers reconnect with a fresh snapshot within the grace period", () => {
    const client = setup();
    const found = client.startMatch();
    client.move(0, { type: "draw" });
    client.dev.dropConnection(1000);
    vi.advanceTimersByTime(1000);
    client.transport.send("reconnect", { matchId: found.matchId });
    vi.advanceTimersByTime(2 * LATENCY);
    const snapshot = client.last("reconnect");
    const server = client.server.fullStateForTests();
    if (server === null) throw new Error("No game");
    expect(snapshot?.state).toEqual(toVisibleState(server));
    expect(snapshot?.state.moveCount).toBe(1);
    expect(client.server.resultForTests()).toBeNull();
  });

  it("forfeits a player who stays away past the grace period, and tells them on return", () => {
    const client = setup();
    const found = client.startMatch();
    client.dev.dropConnection(6000);
    vi.advanceTimersByTime(5000);
    expect(client.server.resultForTests()).toMatchObject({ winnerId: BOT_ID, reason: "forfeit" });
    vi.advanceTimersByTime(1000);
    client.transport.send("reconnect", { matchId: found.matchId });
    vi.advanceTimersByTime(2 * LATENCY);
    expect(client.last("reconnect")?.result).toMatchObject({
      winnerId: BOT_ID,
      reason: "forfeit",
    });
  });
});

describe("fake server: hidden information", () => {
  it("never sends the seed or a card that is face down or in the stock", () => {
    const seed = seedNumber(7);
    const leaks: string[] = [];
    let server: ReturnType<typeof createFakeConnection>["server"] | null = null;
    const client = setup({
      server: { seed, timeLimitMs: 120_000, bot: { enabled: true, moveIntervalMs: 300 } },
      onServerSend: (name, payload) => {
        const text = JSON.stringify(payload);
        if (text.includes(seed)) leaks.push(`${name} contains the seed`);
        const state = server?.fullStateForTests();
        if (state === null || state === undefined) return;
        const hidden = new Set<string>([
          ...state.tableau.flatMap((column) => column.faceDown.map(key)),
          ...state.stock.map(key),
        ]);
        for (const card of cardsIn(payload)) {
          if (hidden.has(key(card))) leaks.push(`${name} contains hidden ${key(card)}`);
        }
      },
    });
    server = client.server;
    const found = client.startMatch();

    // Play random legal moves, including rejected and late ones, and a reconnect.
    let view: VisibleState = found.state;
    for (let step = 0; step < 150; step++) {
      const moves = legalMoves(view);
      const chosen = moves[step % moves.length];
      if (chosen === undefined) break;
      if (step % 17 === 0) client.dev.rejectNextMove();
      if (step === 60) {
        client.dev.dropConnection(500);
        vi.advanceTimersByTime(500);
        client.transport.send("reconnect", { matchId: found.matchId });
      }
      client.move(view.moveCount, chosen);
      client.move(view.moveCount, chosen); // a late duplicate
      const state = client.server.fullStateForTests();
      if (state === null) break;
      view = toVisibleState(state);
    }
    client.dev.forceTimeout();
    vi.advanceTimersByTime(1000);

    expect(leaks).toEqual([]);
    expect(client.sent.length).toBeGreaterThan(100);
    expect(client.sent.some((entry) => entry.name === "moveAccepted")).toBe(true);
  });
});

function key(card: Card): string {
  return `${card.rank}${card.suit}`;
}

/** Every object with a suit and a rank anywhere in a payload. */
function cardsIn(value: unknown): Card[] {
  if (Array.isArray(value)) return value.flatMap(cardsIn);
  if (typeof value !== "object" || value === null) return [];
  const record = value as Record<string, unknown>;
  if (typeof record.suit === "string" && typeof record.rank === "number")
    return [record as unknown as Card];
  return Object.values(record).flatMap(cardsIn);
}
