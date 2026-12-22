/** The account room on the real server. */
import { ACCOUNT_ROOM } from "@solitaire-clash/shared";
import type { RoomLike } from "../colyseus/colyseusTransport.ts";
import { type ColyseusDeps, enterRoom } from "../colyseus/connectColyseus.ts";
import type { ServerEndpoint, ServerPlaceholders } from "../serverConfig.ts";
import type { AccountConnection, AccountListener, AccountMessage } from "./accountConnection.ts";

const MESSAGES = ["account", "economyEvent", "accountError"] as const;

export function openColyseusAccount(
  endpoint: ServerEndpoint,
  config: Pick<ServerPlaceholders, "getAuthToken">,
  listener: AccountListener,
  deps: ColyseusDeps = {},
): AccountConnection {
  const log = deps.log ?? ((message, payload) => console.warn(`[account] ${message}`, payload));
  let room: RoomLike | null = null;
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    room = null;
    listener.closed();
  };

  enterRoom(endpoint, config, (client) => client.create(ACCOUNT_ROOM), deps).then((joined) => {
    if (over) {
      joined.leave(true).catch(() => undefined);
      return;
    }
    room = joined;
    // The room cannot be joined again: a new one is created instead.
    if (joined.reconnection !== undefined) joined.reconnection.enabled = false;
    for (const name of MESSAGES) {
      joined.onMessage(name, (payload) => {
        if (!over) listener.message({ name, payload } as AccountMessage);
      });
    }
    joined.onDrop(end);
    joined.onLeave(end);
    joined.onError((code, message) => log("room error", { code, message }));
  }, end);

  return {
    send: (name, payload) => room?.send(name, payload),
    close: () => {
      if (over) return;
      over = true;
      room?.leave(true).catch(() => undefined);
      room = null;
    },
  };
}
