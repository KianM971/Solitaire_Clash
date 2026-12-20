/**
 * Opens a match connection to the real Colyseus server. The room name, join method, join options
 * and auth token are placeholders from serverConfig.ts until Kian confirms them.
 */
import { Client } from "@colyseus/sdk";
import type { ServerEndpoint, ServerPlaceholders } from "../serverConfig.ts";
import type { MatchConnection } from "../transport.ts";
import { createColyseusTransport, type RoomLike } from "./colyseusTransport.ts";

/** The part of the SDK's `Client` used here. */
export interface ClientLike {
  auth: { token: string | undefined };
  joinOrCreate(roomName: string, options?: unknown): Promise<RoomLike>;
  join(roomName: string, options?: unknown): Promise<RoomLike>;
  create(roomName: string, options?: unknown): Promise<RoomLike>;
}

export interface ColyseusDeps {
  /** Replace in tests. */
  readonly createClient?: (endpoint: ServerEndpoint) => ClientLike;
  readonly log?: (message: string, payload: unknown) => void;
}

export function createSdkClient(endpoint: ServerEndpoint): ClientLike {
  // Settings instead of a URL string: see parseServerUrl.
  return new Client({ ...endpoint });
}

export function connectColyseus(
  endpoint: ServerEndpoint,
  config: ServerPlaceholders,
  deps: ColyseusDeps = {},
): MatchConnection {
  const client = (deps.createClient ?? createSdkClient)(endpoint);
  const joining = (async () => {
    const token = await config.getAuthToken();
    if (token !== null) client.auth.token = token;
    return client[config.joinMethod](config.queueRoomName, { ...config.joinOptions });
  })();
  const options = deps.log === undefined ? {} : { log: deps.log };
  // No dev hooks: a real server cannot be told to drop or reject things.
  return { transport: createColyseusTransport(joining, options), dev: null };
}
