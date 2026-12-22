import type { ClientMessages, ServerMessages } from "@solitaire-clash/shared";

/**
 * - `connecting`: the first connection is being opened (joining the room). Messages sent now are
 *   lost; the match client sends what it needs once it is `connected`.
 * - `connected`: messages flow both ways.
 * - `reconnecting`: the connection was lost and the transport is trying to get it back. Messages sent
 *   now are lost. Once it is `connected` again, ask for a fresh snapshot with `reconnect`.
 * - `closed`: the match connection is over (after `leave`, or when reconnecting gave up).
 */
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "closed";

/** Why a transport closed without `leave()` being called. */
export interface TransportFailure {
  /** `joinFailed`: never got into the room. `lost`: the connection ended and did not come back. */
  readonly kind: "joinFailed" | "lost";
  /** For logs, not for players. */
  readonly detail: string;
}

/**
 * The client's side of a match connection. It mirrors the Colyseus room API (`room.send`,
 * `room.onMessage`, `room.leave`) typed with the shared contract, so the fake server and the real
 * Colyseus room (src/net/colyseus/) can sit behind the same interface.
 */
export interface MatchTransport {
  readonly status: ConnectionStatus;
  /** Set when the status became `closed` without `leave()`. Null otherwise. */
  readonly failure: TransportFailure | null;
  send<K extends keyof ClientMessages>(name: K, payload: ClientMessages[K]): void;
  /** Returns a function that removes the handler. */
  onMessage<K extends keyof ServerMessages>(
    name: K,
    handler: (payload: ServerMessages[K]) => void,
  ): () => void;
  /** Returns a function that removes the handler. */
  onStatusChange(handler: (status: ConnectionStatus) => void): () => void;
  /** Leaves the match on purpose. The server counts leaving a running match as a forfeit. */
  leave(): void;
}

/**
 * A place in the ranks to try out, for the running match:
 * - `placement`: the second of the placement matches. `lastPlacement`: the one that gives a rating.
 * - `beforePromotion`: a win goes up a tier. `beforeDemotion`: a loss goes down one.
 */
export type DevRating = "placement" | "lastPlacement" | "beforePromotion" | "beforeDemotion";

/** Test and dev controls that only the fake server offers. Null for a real server. */
export interface MatchDevHooks {
  /** The server rejects the next move or undo it would have accepted. */
  rejectNextMove(): void;
  /** Cuts the connection for this long. Messages in flight are lost. */
  dropConnection(durationMs: number): void;
  /** The opponent loses their connection for this long. */
  dropOpponent(durationMs: number): void;
  /** The opponent clears the deal, with this long left until they can no longer be beaten. */
  clearOpponent(leadMs: number): void;
  /** Ends the match now as if the time limit had run out. */
  forceTimeout(): void;
  /** Changes the player's own rating in the running match. Does nothing in unrated matches. */
  setRating(rating: DevRating): void;
  /** How long the server waits for a lost player before they forfeit. */
  readonly reconnectGraceMs: number;
}

export interface MatchConnection {
  readonly transport: MatchTransport;
  readonly dev: MatchDevHooks | null;
}
