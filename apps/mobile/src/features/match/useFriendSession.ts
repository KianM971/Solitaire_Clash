import type { MatchFormat, MatchSnapshot } from "@solitaire-clash/shared";
import { useEffect, useState } from "react";
import { type Invite, inviteErrorText } from "../../net/invite/inviteApi.ts";
import type { MatchConnection } from "../../net/transport.ts";
import { type MatchSession, type OpenMatchSession, openMatchSession } from "./useMatch.ts";

export interface FriendOpening {
  readonly connection: MatchConnection;
  /** The invite to share. Null for the friend who joins. */
  readonly invite: Invite | null;
}

export type FriendSessionState =
  | { readonly status: "opening" }
  | { readonly status: "failed"; readonly message: string }
  | {
      readonly status: "ready";
      readonly session: MatchSession;
      readonly invite: Invite | null;
      /** What the host chose, as the server says. Null until the match is found. */
      readonly format: MatchFormat | null;
    };

/**
 * Opens a friend match for as long as the screen is mounted and waits for `matchFound` (no queue).
 * Unmounting leaves it, which the server counts as a forfeit once the match is running.
 */
export function useFriendSession(open: () => Promise<FriendOpening>): FriendSessionState {
  const [state, setState] = useState<FriendSessionState>({ status: "opening" });
  // Opened once, when the screen opens.
  const [initialOpen] = useState(() => open);

  useEffect(() => {
    let cancelled = false;
    let opened: OpenMatchSession | null = null;
    initialOpen().then(
      ({ connection, invite }) => {
        if (cancelled) {
          connection.transport.leave();
          return;
        }
        const showFormat = ({ format }: MatchSnapshot) =>
          setState((now) => (now.status === "ready" ? { ...now, format } : now));
        connection.transport.onMessage("matchFound", showFormat);
        connection.transport.onMessage("reconnect", showFormat);
        opened = openMatchSession(connection);
        opened.client.waitForMatch();
        setState({ status: "ready", session: opened, invite, format: null });
      },
      (error: unknown) => {
        if (!cancelled) setState({ status: "failed", message: inviteErrorText(error) });
      },
    );
    return () => {
      cancelled = true;
      opened?.close();
    };
  }, [initialOpen]);

  return state;
}
