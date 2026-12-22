/**
 * MatchTransport on top of a Colyseus room from the official client, @colyseus/sdk (the successor
 * of colyseus.js). Message names and payloads are the shared contract's, sent as-is.
 *
 * Connection status comes from the SDK's own automatic reconnection (0.18): `onDrop` when the
 * socket is lost, `onReconnect` when the SDK got back in with the room's reconnection token, and
 * `onLeave` when the room is over. The match client sends the contract's `reconnect` message after
 * every `onReconnect`.
 *
 * Pure TypeScript: it only knows the small RoomLike shape below, so tests use a hand-written room.
 */
import type { ClientMessages, ServerMessages } from "@solitaire-clash/shared";
import type { ConnectionStatus, MatchTransport, TransportFailure } from "../transport.ts";

/** The part of the SDK's `Room` this adapter uses. The real `Room` satisfies it. */
export interface RoomLike {
  send(type: string, payload?: unknown): void;
  /** Returns a function that removes the handler. */
  onMessage(type: string, callback: (payload: unknown) => void): () => void;
  onDrop(callback: (code: number, reason?: string) => void): unknown;
  onReconnect(callback: () => void): unknown;
  onLeave(callback: (code: number, reason?: string) => void): unknown;
  onError(callback: (code: number, message?: string) => void): unknown;
  leave(consented?: boolean): Promise<number>;
  /** The SDK's settings for coming back after a lost connection. */
  readonly reconnection?: { minUptime: number; enabled?: boolean };
}

/** Close codes from @colyseus/shared-types, copied so tests need no SDK. */
export const CLOSE_CODE = {
  CONSENTED: 4000,
  FAILED_TO_RECONNECT: 4003,
} as const;

export interface ColyseusTransportOptions {
  /** For room errors, which do not close the room. */
  readonly log?: (message: string, payload: unknown) => void;
}

type Handler = (payload: never) => void;

/**
 * Wraps a room that is still being joined. The transport is `connecting` until `joining` resolves,
 * then `connected`; if it rejects, the transport is `closed` with a `joinFailed` failure.
 */
export function createColyseusTransport(
  joining: Promise<RoomLike>,
  options: ColyseusTransportOptions = {},
): MatchTransport {
  const log = options.log ?? ((message, payload) => console.warn(`[colyseus] ${message}`, payload));
  const handlers = new Map<string, Set<Handler>>();
  const statusHandlers = new Set<(status: ConnectionStatus) => void>();
  let room: RoomLike | null = null;
  let status: ConnectionStatus = "connecting";
  let failure: TransportFailure | null = null;
  let left = false;

  const setStatus = (next: ConnectionStatus) => {
    if (status === "closed" || status === next) return;
    status = next;
    for (const handler of [...statusHandlers]) handler(next);
  };

  const close = (nextFailure: TransportFailure | null) => {
    if (status === "closed") return;
    failure = nextFailure;
    setStatus("closed");
  };

  /** One room listener per message name, added the first time anyone listens for it. */
  const listened = new Set<string>();
  const listenOnRoom = (target: RoomLike, name: string) => {
    if (listened.has(name)) return;
    listened.add(name);
    target.onMessage(name, (payload) => {
      if (status === "closed") return;
      for (const handler of [...(handlers.get(name) ?? [])]) handler(payload as never);
    });
  };

  joining.then(
    (joined) => {
      if (left) {
        // leave() was called while joining: leave the room now, on purpose.
        joined.leave(true).catch(() => undefined);
        return;
      }
      room = joined;
      // By default the SDK gives up if the connection is lost within 5 seconds of joining. That is
      // just when a host leaves the app to share the invite.
      if (joined.reconnection !== undefined) joined.reconnection.minUptime = 0;
      for (const name of handlers.keys()) listenOnRoom(joined, name);
      joined.onDrop(() => setStatus("reconnecting"));
      joined.onReconnect(() => setStatus("connected"));
      joined.onLeave((code, reason) => {
        room = null;
        if (left || code === CLOSE_CODE.CONSENTED) close(null);
        else
          close({ kind: "lost", detail: `closed with code ${code}${reason ? `: ${reason}` : ""}` });
      });
      joined.onError((code, message) => log("room error", { code, message }));
      setStatus("connected");
    },
    (error: unknown) => {
      if (left) return;
      close({ kind: "joinFailed", detail: error instanceof Error ? error.message : String(error) });
    },
  );

  return {
    get status() {
      return status;
    },
    get failure() {
      return failure;
    },
    send<K extends keyof ClientMessages>(name: K, payload: ClientMessages[K]) {
      // The SDK would queue messages while reconnecting. The interface promises they are lost
      // instead, so nothing stale (an old seq, a clockSync) arrives after the fresh snapshot.
      if (status !== "connected" || room === null) return;
      room.send(name, payload);
    },
    onMessage<K extends keyof ServerMessages>(
      name: K,
      handler: (payload: ServerMessages[K]) => void,
    ) {
      const set = handlers.get(name) ?? new Set<Handler>();
      handlers.set(name, set);
      set.add(handler as Handler);
      if (room !== null) listenOnRoom(room, name);
      return () => set.delete(handler as Handler);
    },
    onStatusChange(handler) {
      statusHandlers.add(handler);
      return () => statusHandlers.delete(handler);
    },
    leave() {
      if (left || status === "closed") return;
      left = true;
      // A consented leave also cancels the SDK's pending reconnection attempts.
      room?.leave(true).catch(() => undefined);
      close(null);
    },
  };
}
