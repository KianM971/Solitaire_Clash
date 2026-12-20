/**
 * The one place that decides which server a match talks to. For now that is always the in-process
 * fake server; step 5 adds the real colyseus.js room here behind the same MatchTransport interface.
 *
 * This is the only file outside src/net/fake/ that may import from it.
 */
import { createFakeConnection, type FakeConnectionOptions } from "./fake/fakeTransport.ts";
import type { MatchConnection } from "./transport.ts";

export type ConnectOptions = FakeConnectionOptions;

export function connectToMatch(options: ConnectOptions = {}): MatchConnection {
  const { transport, dev } = createFakeConnection(options);
  return { transport, dev };
}
