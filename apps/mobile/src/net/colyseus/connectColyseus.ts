/**
 * Opens connections to the real Colyseus server. For the public queue, the room name, join method
 * and join options are placeholders from serverConfig.ts until the server has one.
 */
import { Client } from "@colyseus/sdk";
import type { ServerEndpoint, ServerPlaceholders } from "../serverConfig.ts";
import type { MatchConnection, MatchTransport } from "../transport.ts";
import { createColyseusTransport, type RoomLike } from "./colyseusTransport.ts";

/** The part of the SDK's `Client` used here. */
export interface ClientLike {
  auth: { token: string | undefined };
  joinOrCreate(roomName: string, options?: unknown): Promise<RoomLike>;
  join(roomName: string, options?: unknown): Promise<RoomLike>;
  create(roomName: string, options?: unknown): Promise<RoomLike>;
  joinById(roomId: string, options?: unknown): Promise<RoomLike>;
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

/** Logs in and enters a room. Rejects with the server's error if that fails. */
export async function enterRoom(
  endpoint: ServerEndpoint,
  config: Pick<ServerPlaceholders, "getAuthToken">,
  enter: (client: ClientLike) => Promise<RoomLike>,
  deps: ColyseusDeps = {},
): Promise<RoomLike> {
  const client = (deps.createClient ?? createSdkClient)(endpoint);
  const token = await config.getAuthToken();
  if (token !== null) client.auth.token = token;
  return enter(client);
}

/** The same for a match. `joined` rejects with the server's error if that fails. */
export function openRoom(
  endpoint: ServerEndpoint,
  config: Pick<ServerPlaceholders, "getAuthToken">,
  enter: (client: ClientLike) => Promise<RoomLike>,
  deps: ColyseusDeps = {},
): { readonly transport: MatchTransport; readonly joined: Promise<void> } {
  const joining = enterRoom(endpoint, config, enter, deps);
  const options = deps.log === undefined ? {} : { log: deps.log };
  // The transport first, so it is connected by the time `joined` resolves.
  const transport = createColyseusTransport(joining, options);
  return { transport, joined: joining.then(() => undefined) };
}

export function connectColyseus(
  endpoint: ServerEndpoint,
  config: ServerPlaceholders,
  deps: ColyseusDeps = {},
): MatchConnection {
  const { transport, joined } = openRoom(
    endpoint,
    config,
    (client) => client[config.joinMethod](config.queueRoomName, { ...config.joinOptions }),
    deps,
  );
  // The transport reports a failed join as its `failure`.
  joined.catch(() => undefined);
  // No dev hooks: a real server cannot be told to drop or reject things.
  return { transport, dev: null };
}
