import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import { Client, type Room } from "@colyseus/sdk";
import {
  applyMove,
  applyMoveToView,
  type ClientMessages,
  createDeal,
  createGame,
  type DealTransform,
  type FriendMatchOptions,
  type GameState,
  type Move,
  type Seed,
  type ServerMessages,
  type VisibleState,
} from "@solitaire-clash/shared";
import { createSolver } from "@solitaire-clash/solver";
import { vi } from "vitest";
import type { Economy } from "../economy/index.ts";
import { createGameServer } from "../index.ts";
import { DEFAULT_MATCH_CONFIG, type MatchConfig } from "./config.ts";
import { createDevAccounts, createDevDeals, createDevEconomy } from "./dev-services.ts";
import { createFriendMatchRoom } from "./friend-match-room.ts";
import { type DealSource, MemoryMatchStore } from "./services.ts";

export const TEST_SEED: Seed = "8".padStart(64, "0");

/**
 * Clears the deal of TEST_SEED. Names columns and never suits, so it works with every transform.
 * d = draw, wf = waste to foundation, w3 = waste to column 3, 4f = column 4 to foundation,
 * 56x3 = three cards from column 5 to column 6.
 */
export const WINNING_MOVES: readonly Move[] = `
  30x1 65x1 45x1 d d w6 56x3 64x4 d d 46x4 d d 64x4 46x4 d 64x4 d w4 d 46x5 64x5 46x5 d 64x5 d d wf
  4f 46x4 d d 64x4 d wf d w0 d d 46x4 w0 50x1 54x1 5f 5f 5f 15x1 1f 31x1 w3 63x5 61x1 61x1 d wf
  16x1 34x3 61x1 d wf 2f 26x1 d w5 43x3 05x5 w0 wf 3f d wf 3f 3f wf 4f w1 31x4 wf w6 d w5 5f 4f 3f
  w3 63x3 6f w6 w3 w5 14x2 wf 43x3 45x1 4f 5f 3f 5f 5f 50x5 1f 2f 1f 1f 3f 04x6 4f 3f 4f 42x4 2f 1f
  3f 3f 6f 3f 2f 1f 6f 2f 3f 5f 2f 3f d wf 1f`
  .trim()
  .split(/\s+/)
  .map(parseMove);

function parseMove(text: string): Move {
  if (text === "d") return { type: "draw" };
  if (text === "wf") return { type: "wasteToFoundation" };
  if (text.startsWith("w")) return { type: "wasteToTableau", to: Number(text[1]) };
  const from = Number(text[0]);
  if (text.endsWith("f")) return { type: "tableauToFoundation", from };
  return { type: "tableauToTableau", from, to: Number(text[1]), count: Number(text[3]) };
}

/** Enough different deals for a series. The solver finds a win for the others within moments. */
export const SERIES_SEEDS: readonly Seed[] = [
  TEST_SEED,
  ...["3", "6"].map((digit) => digit.padStart(64, "0")),
];

/** Clears the deal of one of the SERIES_SEEDS. */
export function winningMoves(seed: Seed): readonly Move[] {
  if (seed === TEST_SEED) return WINNING_MOVES;
  const solution = createSolver().solve(createGame(createDeal(seed)));
  if (solution.outcome !== "solvable") throw new Error("The solver found no win");
  // Such a move names a suit, so it would not work with every transform.
  if (solution.moves.some(({ type }) => type === "foundationToTableau")) {
    throw new Error("Choose a seed that can be won without moving cards back");
  }
  return solution.moves;
}

/** The full game before the first and after each of the winning moves. */
export function winningStates(transform: DealTransform, seed: Seed = TEST_SEED): GameState[] {
  const states = [createGame(createDeal(seed, transform))];
  for (const move of winningMoves(seed)) {
    const played = applyMove(states.at(-1) as GameState, move);
    if (!played.ok) throw new Error(`The winning moves are wrong: ${played.reason}`);
    states.push(played.state);
  }
  return states;
}

const FAST: MatchConfig = {
  ...DEFAULT_MATCH_CONFIG,
  startDelayMs: 0,
  seriesBreakMs: 50,
  reconnectGraceMs: 5_000,
  progressIntervalMs: 10,
  maxMessagesPerSecond: 10_000,
};

/**
 * Starts a real server on a free port, with one extra room type for each set of settings. The deal
 * with the ID "dev-0" is the first of the seeds, and so on.
 */
export async function startTestServer(
  rooms: Readonly<Record<string, Partial<MatchConfig>>> = {},
  seeds: readonly Seed[] = [TEST_SEED],
  economy: Economy = createDevEconomy(),
  deals: DealSource = createDevDeals(seeds),
) {
  const store = new MemoryMatchStore();
  const services = {
    deals,
    accounts: createDevAccounts(),
    store,
    economy,
  };
  const server = createGameServer(services, FAST);
  for (const [name, config] of Object.entries(rooms)) {
    server.define(name, createFriendMatchRoom(services, { ...FAST, ...config }));
  }
  await server.listen(0, "127.0.0.1");
  const address = server.transport.server?.address() as AddressInfo;
  return { port: address.port, store, stop: () => server.gracefullyShutdown(false) };
}

/** A phone's way to the server, which can fail like a real one. Connect to `port`. */
export async function startPhoneNetwork(serverPort: number) {
  const sockets = new Set<Socket>();
  let silent = false;
  const forward = (from: Socket, to: Socket) => {
    sockets.add(from);
    from.on("data", (data) => {
      if (!silent) to.write(data);
    });
    from.on("error", () => {});
    from.on("close", () => {
      if (!silent) to.destroy();
    });
  };
  const network = createServer((phone) => {
    const server = connect(serverPort, "127.0.0.1");
    forward(phone, server);
    forward(server, phone);
  });
  await new Promise<void>((resolve) => network.listen(0, "127.0.0.1", resolve));
  const cut = () => {
    for (const socket of sockets) socket.destroy();
  };
  return {
    port: (network.address() as AddressInfo).port,
    /** The server notices at once that the connection is gone, but gets no goodbye. */
    cut,
    /** Nothing gets through any more, and the server still thinks that the phone is connected. */
    goSilent: () => {
      silent = true;
    },
    stop: () => {
      cut();
      network.close();
    },
  };
}

type Received = {
  [T in keyof ServerMessages]: { readonly type: T; readonly message: ServerMessages[T] };
}[keyof ServerMessages];

/** A scripted player that follows the contract like the real app has to. */
export class TestPlayer {
  readonly room: Room;
  readonly received: Received[] = [];
  /** Every frame exactly as it came over the network. */
  readonly frames: Uint8Array[] = [];
  readonly closeCodes: number[] = [];
  /** What this player sees, kept up to date like in the app. */
  view: VisibleState | null;
  readonly #client: Client;

  private constructor(client: Client, room: Room, view: VisibleState | null = null) {
    this.#client = client;
    this.room = room;
    this.view = view;
    room.reconnection.enabled = false;
    const { events } = room.connection;
    const onFrame = events.onmessage;
    events.onmessage = (event) => {
      this.frames.push(new Uint8Array(event.data));
      onFrame?.(event);
    };
    room.onMessage("*", (type, message) => {
      this.received.push({ type, message } as Received);
      if (
        type === "matchFound" ||
        type === "reconnect" ||
        type === "moveRejected" ||
        type === "undoAccepted"
      ) {
        this.view = message.state;
      }
    });
    room.onLeave((code) => {
      this.closeCodes.push(code);
    });
  }

  /** `options` can be anything, because the server must not trust them. */
  static async create(
    port: number,
    name: string,
    roomName = "friendMatch",
    options?: unknown,
  ): Promise<TestPlayer> {
    const client = createClient(port, name);
    return new TestPlayer(client, await client.create(roomName, options as never));
  }

  static async join(
    port: number,
    name: string,
    inviteCode: string,
    options?: unknown,
  ): Promise<TestPlayer> {
    const client = createClient(port, name);
    return new TestPlayer(client, await client.joinById(inviteCode, options as never));
  }

  /** Opens a new connection after the old one was lost. */
  async reconnect(): Promise<TestPlayer> {
    const room = await this.#client.reconnect(this.room.reconnectionToken);
    return new TestPlayer(this.#client, room, this.view);
  }

  /** What an app does that was closed: it starts again and knows only the token it had stored. */
  static async returnWith(port: number, reconnectionToken: string): Promise<TestPlayer> {
    const client = new Client(`http://127.0.0.1:${port}`);
    return new TestPlayer(client, await client.reconnect(reconnectionToken));
  }

  /** Cuts the connection without telling the server that the player quits. */
  async loseConnection(): Promise<void> {
    await this.room.leave(false);
  }

  send<T extends keyof ClientMessages>(type: T, message: ClientMessages[T]): void {
    this.room.send(type, message);
  }

  all<T extends keyof ServerMessages>(type: T): ServerMessages[T][] {
    return this.received.filter((item) => item.type === type).map((item) => item.message) as never;
  }

  /** Waits until at least `count` messages of this type have arrived and returns the last one. */
  async wait<T extends keyof ServerMessages>(type: T, count = 1): Promise<ServerMessages[T]> {
    return vi.waitFor(
      () => {
        const messages = this.all(type);
        if (messages.length < count) throw new Error(`Still waiting for ${type}`);
        return messages.at(-1) as ServerMessages[T];
      },
      { timeout: 4_000, interval: 2 },
    );
  }

  async play(move: Move): Promise<void> {
    const { view } = this;
    if (view === null) throw new Error("The match has not started");
    const seq = view.moveCount;
    const answersBefore = this.all("moveAccepted").length;
    this.send("move", { seq, move });
    const answer = await this.wait("moveAccepted", answersBefore + 1);
    if (answer.seq !== seq) throw new Error("The answer is for another move");
    // After a winning move, a busy computer may have received the next game already.
    if (this.view === view) this.view = applyMoveToView(view, move, answer.revealed);
  }

  async undo(): Promise<void> {
    if (this.view === null) throw new Error("The match has not started");
    const answersBefore = this.all("undoAccepted").length;
    this.send("undo", { seq: this.view.moveCount });
    await this.wait("undoAccepted", answersBefore + 1);
  }

  async playAll(moves: readonly Move[]): Promise<void> {
    for (const move of moves) await this.play(move);
  }

  /** Returns once the server has handled everything this player sent before. */
  async sync(): Promise<void> {
    const before = this.all("clockSync").length;
    this.send("clockSync", { clientSentAt: 0 });
    await this.wait("clockSync", before + 1);
  }
}

export function createClient(port: number, name: string): Client {
  const client = new Client(`http://127.0.0.1:${port}`);
  client.auth.token = `guest:${name}`;
  return client;
}

/** Two players in a match that has just started. */
export async function startMatch(
  port: number,
  roomName?: string,
  options?: FriendMatchOptions,
): Promise<[TestPlayer, TestPlayer]> {
  const host = await TestPlayer.create(port, "anna", roomName, options);
  const friend = await TestPlayer.join(port, "ben", host.room.roomId);
  await Promise.all([host.wait("matchFound"), friend.wait("matchFound")]);
  return [host, friend];
}
