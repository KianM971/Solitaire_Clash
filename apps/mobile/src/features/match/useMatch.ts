import { useEffect, useState } from "react";
import { LayoutAnimation } from "react-native";
import { useStore } from "zustand";
import { type ConnectOptions, connectToMatch } from "../../net/connect.ts";
import type { MatchConnection, MatchDevHooks } from "../../net/transport.ts";
import { createMatchClient, type MatchClient, type MatchState } from "./matchStore.ts";

export interface MatchSession {
  readonly client: MatchClient;
  readonly dev: MatchDevHooks | null;
}

export interface OpenMatchSession extends MatchSession {
  /** Leaves the match (a forfeit if it is still running) and stops listening. */
  close(): void;
}

/** Puts a match client on a connection. The caller must `close()` it. */
export function openMatchSession(connection: MatchConnection): OpenMatchSession {
  const client = createMatchClient(connection.transport);
  // Every change of the visible board animates, so a rollback after a rejection or a reconnect
  // slides cards back instead of jumping. Placeholder until the shared board has real motion.
  const unsubscribe = client.store.subscribe((next, previous) => {
    if (next.game?.history.state !== previous.game?.history.state && previous.game !== null) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
  });
  return {
    client,
    dev: connection.dev,
    close() {
      unsubscribe();
      client.leave();
    },
  };
}

/**
 * Opens a match connection for as long as the screen is mounted and joins the queue. Unmounting
 * leaves the match, which the server counts as a forfeit if it is still running.
 */
export function useMatchSession(options: ConnectOptions): MatchSession | null {
  const [session, setSession] = useState<MatchSession | null>(null);
  // The options are read once, when the screen opens.
  const [initialOptions] = useState(options);

  useEffect(() => {
    const opened = openMatchSession(connectToMatch(initialOptions));
    opened.client.findMatch({ mode: "ranked" });
    setSession(opened);
    return () => opened.close();
  }, [initialOptions]);

  return session;
}

export function useMatchState<T>(session: MatchSession, select: (state: MatchState) => T): T {
  return useStore(session.client.store, select);
}

/** Server time, refreshed a few times a second for clocks. */
export function useServerNow(session: MatchSession, intervalMs = 250): number {
  return useTicking(session.client.serverNow, intervalMs);
}

/** The player's own clock (server time plus undo penalties), refreshed like `useServerNow`. */
export function useOwnNow(session: MatchSession, intervalMs = 250): number {
  // Reading the game re-renders at once when an undo adds a penalty.
  useMatchState(session, (state) => state.game);
  useTicking(session.client.ownNow, intervalMs);
  return session.client.ownNow();
}

function useTicking(read: () => number, intervalMs: number): number {
  const [now, setNow] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setNow(read()), intervalMs);
    return () => clearInterval(timer);
  }, [read, intervalMs]);
  return now;
}
