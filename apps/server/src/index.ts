import { createEndpoint, createRouter, Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { ACCOUNT_ROOM, FRIEND_MATCH_ROOM } from "@solitaire-clash/shared";
import { createAccountRoom } from "./account/account-room.ts";
import { GuardedHttpServer } from "./guarded-http-server.ts";
import type { MatchConfig } from "./match/config.ts";
import { createFriendMatchRoom } from "./match/friend-match-room.ts";
import type { MatchServices } from "./match/services.ts";

/** The largest real message is a move, which is far smaller than this. */
const MAX_MESSAGE_BYTES = 1024;

/** Creates the game server. Call `listen` to start it. */
export function createGameServer(services: MatchServices, config: MatchConfig): Server {
  const server = new Server({
    greet: false,
    transport: new WebSocketTransport({
      server: new GuardedHttpServer(),
      maxPayload: MAX_MESSAGE_BYTES,
    }),
  });
  server.router = createRouter(
    { health: createEndpoint("/health", { method: "GET" }, async () => ({ status: "ok" })) },
    { openapi: { disabled: true } },
  );
  server.define(FRIEND_MATCH_ROOM, createFriendMatchRoom(services, config));
  server.define(ACCOUNT_ROOM, createAccountRoom(services, config));
  return server;
}
