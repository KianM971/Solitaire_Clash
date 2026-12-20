/**
 * A hand-written stand-in for the SDK's Room, for tests. It behaves like the SDK 0.18 room as far
 * as the adapter can see: handlers per message type, onDrop / onReconnect / onLeave, and a
 * consented leave that fires onLeave with CONSENTED. No network.
 */
import { CLOSE_CODE, type RoomLike } from "./colyseusTransport.ts";

type Listener<A extends unknown[]> = (...args: A) => void;

export class MockRoom implements RoomLike {
  readonly sent: { type: string; payload: unknown }[] = [];
  readonly leaveCalls: boolean[] = [];
  private readonly messageHandlers = new Map<string, Set<(payload: unknown) => void>>();
  private readonly drops = new Set<Listener<[number, string?]>>();
  private readonly reconnects = new Set<Listener<[]>>();
  private readonly leaves = new Set<Listener<[number, string?]>>();
  private readonly errors = new Set<Listener<[number, string?]>>();
  private ended = false;

  send(type: string, payload?: unknown): void {
    this.sent.push({ type, payload });
  }

  onMessage(type: string, callback: (payload: unknown) => void): () => void {
    const set = this.messageHandlers.get(type) ?? new Set();
    this.messageHandlers.set(type, set);
    set.add(callback);
    return () => set.delete(callback);
  }

  onDrop(callback: Listener<[number, string?]>): void {
    this.drops.add(callback);
  }

  onReconnect(callback: Listener<[]>): void {
    this.reconnects.add(callback);
  }

  onLeave(callback: Listener<[number, string?]>): void {
    this.leaves.add(callback);
  }

  onError(callback: Listener<[number, string?]>): void {
    this.errors.add(callback);
  }

  async leave(consented = true): Promise<number> {
    this.leaveCalls.push(consented);
    this.end(CLOSE_CODE.CONSENTED);
    return CLOSE_CODE.CONSENTED;
  }

  // ---- Test controls -----------------------------------------------------------------------

  /** Message types someone listens for. */
  listenedTypes(): string[] {
    return [...this.messageHandlers.entries()]
      .filter(([, set]) => set.size > 0)
      .map(([type]) => type);
  }

  receive(type: string, payload: unknown): void {
    for (const handler of [...(this.messageHandlers.get(type) ?? [])]) handler(payload);
  }

  /** The socket is lost; the SDK starts reconnecting. */
  drop(code = 1006): void {
    for (const handler of [...this.drops]) handler(code, "dropped");
  }

  /** The SDK got back in with the reconnection token. */
  reconnect(): void {
    for (const handler of [...this.reconnects]) handler();
  }

  error(code: number, message: string): void {
    for (const handler of [...this.errors]) handler(code, message);
  }

  /** The room is over, for example after the SDK gave up reconnecting. */
  end(code: number, reason?: string): void {
    if (this.ended) return;
    this.ended = true;
    for (const handler of [...this.leaves]) handler(code, reason);
    // Like the SDK: leaving removes all listeners.
    this.messageHandlers.clear();
  }
}
