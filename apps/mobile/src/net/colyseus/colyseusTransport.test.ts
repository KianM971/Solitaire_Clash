import {
  createDeal,
  createGame,
  MATCH_RULES,
  type MatchSnapshot,
  NO_TRANSFORM,
  toBoardShape,
  toVisibleState,
} from "@solitaire-clash/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMatchClient } from "../../features/match/matchStore.ts";
import { seedNumber } from "../../testing/deals.ts";
import type { ConnectionStatus } from "../transport.ts";
import { CLOSE_CODE, createColyseusTransport } from "./colyseusTransport.ts";
import { MockRoom } from "./mockRoom.ts";

/** Lets the join promise settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function joined() {
  const room = new MockRoom();
  const log = vi.fn();
  const transport = createColyseusTransport(Promise.resolve(room), { log });
  const statuses: ConnectionStatus[] = [];
  transport.onStatusChange((status) => statuses.push(status));
  await settle();
  return { room, transport, statuses, log };
}

function snapshot(matchId = "match-1"): MatchSnapshot {
  const game = createGame(createDeal(seedNumber(1), NO_TRANSFORM));
  const player = (playerId: string) => ({
    playerId,
    displayName: playerId,
    rating: null,
    title: null,
    isGhost: false,
  });
  return {
    matchId,
    mode: "friend",
    format: "single",
    series: null,
    you: player("me"),
    opponents: [player("friend")],
    rules: MATCH_RULES.friend,
    progress: [
      {
        playerId: "friend",
        board: toBoardShape(game),
        connected: true,
        graceEndsAt: null,
        clearedAt: null,
      },
    ],
    state: toVisibleState(game),
    undoCount: 0,
    penaltyMs: 0,
    startsAt: 0,
    endsAt: null,
    result: null,
  };
}

describe("Colyseus transport", () => {
  it("is connecting until the room is joined, then connected", async () => {
    const join = deferred<MockRoom>();
    const transport = createColyseusTransport(join.promise);
    expect(transport.status).toBe("connecting");
    join.resolve(new MockRoom());
    await settle();
    expect(transport.status).toBe("connected");
    expect(transport.failure).toBeNull();
  });

  it("closes with joinFailed when joining fails", async () => {
    const transport = createColyseusTransport(Promise.reject(new Error("room not found")));
    await settle();
    expect(transport.status).toBe("closed");
    expect(transport.failure).toEqual({ kind: "joinFailed", detail: "room not found" });
  });

  it("sends with the contract's names and payloads", async () => {
    const { room, transport } = await joined();
    transport.send("move", { seq: 3, move: { type: "draw" } });
    transport.send("clockSync", { clientSentAt: 42 });
    expect(room.sent).toEqual([
      { type: "move", payload: { seq: 3, move: { type: "draw" } } },
      { type: "clockSync", payload: { clientSentAt: 42 } },
    ]);
  });

  it("drops messages sent while connecting or reconnecting", async () => {
    const join = deferred<MockRoom>();
    const room = new MockRoom();
    const transport = createColyseusTransport(join.promise);
    transport.send("joinQueue", { mode: "ranked" });
    join.resolve(room);
    await settle();
    room.drop();
    transport.send("clockSync", { clientSentAt: 1 });
    expect(room.sent).toEqual([]);
  });

  it("delivers messages to handlers added before and after the join", async () => {
    const join = deferred<MockRoom>();
    const room = new MockRoom();
    const transport = createColyseusTransport(join.promise);
    const early = vi.fn();
    transport.onMessage("opponentProgress", early);
    join.resolve(room);
    await settle();
    const late = vi.fn();
    const remove = transport.onMessage("clockSync", late);

    room.receive("opponentProgress", { playerId: "x" });
    room.receive("clockSync", { clientSentAt: 1, serverTime: 2 });
    expect(early).toHaveBeenCalledWith({ playerId: "x" });
    expect(late).toHaveBeenCalledWith({ clientSentAt: 1, serverTime: 2 });

    remove();
    room.receive("clockSync", { clientSentAt: 1, serverTime: 3 });
    expect(late).toHaveBeenCalledTimes(1);
  });

  it("adds one room listener per message name", async () => {
    const { room, transport } = await joined();
    const first = vi.fn();
    const second = vi.fn();
    transport.onMessage("matchEnd", first);
    transport.onMessage("matchEnd", second);
    expect(room.listenedTypes()).toEqual(["matchEnd"]);
    room.receive("matchEnd", { matchId: "m" });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("maps onDrop to reconnecting and onReconnect to connected", async () => {
    const { room, transport, statuses } = await joined();
    room.drop();
    expect(transport.status).toBe("reconnecting");
    room.reconnect();
    expect(transport.status).toBe("connected");
    expect(statuses).toEqual(["connected", "reconnecting", "connected"]);
  });

  it("closes with lost when the SDK gives up reconnecting", async () => {
    const { room, transport } = await joined();
    room.drop();
    room.end(CLOSE_CODE.FAILED_TO_RECONNECT, "No more retries.");
    expect(transport.status).toBe("closed");
    expect(transport.failure).toEqual({
      kind: "lost",
      detail: "closed with code 4003: No more retries.",
    });
  });

  it("closes without a failure when the server ends the room with consent", async () => {
    const { room, transport } = await joined();
    room.end(CLOSE_CODE.CONSENTED);
    expect(transport.status).toBe("closed");
    expect(transport.failure).toBeNull();
  });

  it("leave() is a consented room.leave and closes once", async () => {
    const { room, transport, statuses } = await joined();
    transport.leave();
    transport.leave();
    expect(room.leaveCalls).toEqual([true]);
    expect(transport.status).toBe("closed");
    expect(transport.failure).toBeNull();
    expect(statuses).toEqual(["connected", "closed"]);
  });

  it("leaves a room that finishes joining after leave()", async () => {
    const join = deferred<MockRoom>();
    const room = new MockRoom();
    const transport = createColyseusTransport(join.promise);
    transport.leave();
    expect(transport.status).toBe("closed");
    join.resolve(room);
    await settle();
    expect(room.leaveCalls).toEqual([true]);
    expect(transport.status).toBe("closed");
  });

  it("ignores messages after closing", async () => {
    const { room, transport } = await joined();
    const handler = vi.fn();
    transport.onMessage("clockSync", handler);
    transport.leave();
    room.receive("clockSync", { clientSentAt: 1, serverTime: 2 });
    expect(handler).not.toHaveBeenCalled();
  });

  it("logs room errors without closing", async () => {
    const { room, transport, log } = await joined();
    room.error(4002, "boom");
    expect(log).toHaveBeenCalledWith("room error", { code: 4002, message: "boom" });
    expect(transport.status).toBe("connected");
  });
});

describe("match client on the Colyseus transport", () => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  async function setup() {
    const join = deferred<MockRoom>();
    const room = new MockRoom();
    const transport = createColyseusTransport(join.promise);
    const client = createMatchClient(transport, { log: () => undefined });
    disposers.push(client.dispose);
    return { join, room, transport, client, state: () => client.store.getState() };
  }

  it("sends joinQueue once the room is joined", async () => {
    const match = await setup();
    match.client.findMatch({ mode: "ranked" });
    expect(match.state().connection).toBe("connecting");
    match.join.resolve(match.room);
    await settle();
    expect(match.room.sent.filter((m) => m.type === "joinQueue")).toEqual([
      { type: "joinQueue", payload: { mode: "ranked" } },
    ]);
  });

  it("waits for matchFound without joinQueue in a friend match", async () => {
    const match = await setup();
    match.client.waitForMatch();
    match.join.resolve(match.room);
    await settle();
    expect(match.room.sent.some((m) => m.type === "joinQueue")).toBe(false);
    match.room.receive("matchFound", snapshot());
    expect(match.state().phase).toBe("playing");
    expect(match.state().info?.mode).toBe("friend");
  });

  it("sends the contract's reconnect after the SDK reconnects, then takes the snapshot", async () => {
    const match = await setup();
    match.client.waitForMatch();
    match.join.resolve(match.room);
    await settle();
    match.room.receive("matchFound", snapshot());

    match.room.drop();
    expect(match.state().connection).toBe("reconnecting");
    match.room.reconnect();
    expect(match.room.sent.at(-1)).toEqual({ type: "reconnect", payload: { matchId: "match-1" } });
    expect(match.state().restoring).toBe(true);

    match.room.receive("reconnect", snapshot());
    expect(match.state().restoring).toBe(false);
    expect(match.state().connection).toBe("connected");
  });

  it("shows why the connection closed", async () => {
    const match = await setup();
    match.client.findMatch({ mode: "ranked" });
    match.join.reject(new Error("offline"));
    await settle();
    expect(match.state().connection).toBe("closed");
    expect(match.state().failure).toEqual({ kind: "joinFailed", detail: "offline" });
  });
});
