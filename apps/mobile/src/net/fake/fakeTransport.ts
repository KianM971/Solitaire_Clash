import type { ClientMessages, ServerMessages } from "@solitaire-clash/shared";
import type {
  ConnectionStatus,
  MatchConnection,
  MatchDevHooks,
  MatchTransport,
} from "../transport.ts";
import {
  DEFAULT_FAKE_SERVER_OPTIONS,
  FakeMatchServer,
  type FakeServerOptions,
} from "./fakeServer.ts";

export interface FakeLinkOptions {
  /** One-way delay. */
  readonly latencyMs: number;
  /** Each message gets up to this much extra delay. Order is kept, as on a WebSocket. */
  readonly jitterMs: number;
}

export const DEFAULT_FAKE_LINK_OPTIONS: FakeLinkOptions = { latencyMs: 60, jitterMs: 40 };

export interface FakeConnectionOptions {
  readonly server?: Partial<Omit<FakeServerOptions, "bot">> & {
    readonly bot?: Partial<FakeServerOptions["bot"]>;
  };
  readonly link?: Partial<FakeLinkOptions>;
  /** Sees every message the moment the server sends it, before the network. For tests. */
  readonly onServerSend?: (name: keyof ServerMessages, payload: unknown) => void;
}

/** More dev controls, for a Best of 3 above all. */
export interface FakeDevHooks extends MatchDevHooks {
  opponentGivesUp(): void;
  opponentLeaves(): void;
  startNextGame(): void;
  stopServer(): void;
}

export interface FakeConnection extends MatchConnection {
  readonly dev: FakeDevHooks;
  /** Only for tests inside src/net/fake/. */
  readonly server: FakeMatchServer;
}

type Handler = (payload: never) => void;

/**
 * Connects to an in-process fake server through a simulated network: latency with jitter, kept in
 * order, and messages in flight lost when the connection drops. Payloads are copied through JSON,
 * as if they had been sent over the wire, so client and server never share objects.
 */
export function createFakeConnection(options: FakeConnectionOptions = {}): FakeConnection {
  const serverOptions: FakeServerOptions = {
    ...DEFAULT_FAKE_SERVER_OPTIONS,
    ...options.server,
    bot: { ...DEFAULT_FAKE_SERVER_OPTIONS.bot, ...options.server?.bot },
  };
  const link: FakeLinkOptions = { ...DEFAULT_FAKE_LINK_OPTIONS, ...options.link };
  const random = serverOptions.random;

  const handlers = new Map<keyof ServerMessages, Set<Handler>>();
  const statusHandlers = new Set<(status: ConnectionStatus) => void>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let status: ConnectionStatus = "connected";
  /** Bumped on every drop, so messages sent before it are lost. */
  let epoch = 0;
  let lastToServer = 0;
  let lastToClient = 0;

  const schedule = (lastAt: number, run: () => void): number => {
    const at = Math.max(lastAt, Date.now() + link.latencyMs + random() * link.jitterMs);
    const sentEpoch = epoch;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (status === "connected" && epoch === sentEpoch) run();
    }, at - Date.now());
    timers.add(timer);
    return at;
  };

  const setStatus = (next: ConnectionStatus) => {
    if (status === next) return;
    status = next;
    for (const handler of [...statusHandlers]) handler(next);
  };

  const server = new FakeMatchServer(serverOptions, (name, payload) => {
    options.onServerSend?.(name, payload);
    if (status !== "connected") return;
    const wire = JSON.stringify(payload);
    lastToClient = schedule(lastToClient, () => {
      const copy: unknown = JSON.parse(wire);
      for (const handler of [...(handlers.get(name) ?? [])]) handler(copy as never);
    });
  });

  const transport: MatchTransport = {
    get status() {
      return status;
    },
    // The fake connection only closes through leave().
    failure: null,
    send<K extends keyof ClientMessages>(name: K, payload: ClientMessages[K]) {
      if (status !== "connected") return;
      const wire = JSON.stringify(payload);
      lastToServer = schedule(lastToServer, () => {
        server.receive(name, JSON.parse(wire) as ClientMessages[K]);
      });
    },
    onMessage<K extends keyof ServerMessages>(
      name: K,
      handler: (payload: ServerMessages[K]) => void,
    ) {
      const set = handlers.get(name) ?? new Set<Handler>();
      handlers.set(name, set);
      set.add(handler as Handler);
      return () => set.delete(handler as Handler);
    },
    onStatusChange(handler) {
      statusHandlers.add(handler);
      return () => statusHandlers.delete(handler);
    },
    leave() {
      if (status === "closed") return;
      server.clientLeft();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      setStatus("closed");
    },
  };

  return {
    transport,
    server,
    dev: {
      reconnectGraceMs: serverOptions.reconnectGraceMs,
      rejectNextMove: () => server.rejectNextMove(),
      forceTimeout: () => server.forceTimeout(),
      setRating: (rating) => server.setRating(rating),
      clearOpponent: (leadMs) => server.clearOpponent(leadMs),
      dropOpponent: (durationMs) => server.dropOpponent(durationMs),
      opponentGivesUp: () => server.giveUpOpponent(),
      opponentLeaves: () => server.leaveOpponent(),
      startNextGame: () => server.endBreak(),
      stopServer: () => server.abort(),
      dropConnection: (durationMs) => {
        if (status !== "connected") return;
        epoch++;
        setStatus("reconnecting");
        server.clientDisconnected();
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (status !== "reconnecting") return;
          // First, or what the server sends to a player who is back would be lost.
          setStatus("connected");
          server.clientReconnected();
        }, durationMs);
        timers.add(timer);
      },
    },
  };
}
