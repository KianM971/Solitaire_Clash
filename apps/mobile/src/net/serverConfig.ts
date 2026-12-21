/**
 * Everything about the real game server that the shared contract does not pin down.
 *
 * Friend matches work on the real server and need only `getAuthToken` from here. The rest of
 * SERVER_PLACEHOLDERS is for the public queue, which the server does not have yet: Kian must
 * confirm those values before SERVER_HAS_QUEUE can be turned on.
 */
import { guestToken } from "./guestLogin.ts";

/** Whether the real server has a public queue for "Find a match". */
export const SERVER_HAS_QUEUE = false;

/**
 * The server URL, from EXPO_PUBLIC_SERVER_URL (see apps/mobile/.env.example). Unset or empty means
 * the app keeps using the in-process fake server.
 *
 * Expo inlines EXPO_PUBLIC_ variables at build time only when they are read exactly like this
 * (`process.env.EXPO_PUBLIC_…` in dot notation), so do not destructure or index process.env.
 */
export function serverUrlFromEnv(): string | undefined {
  return process.env.EXPO_PUBLIC_SERVER_URL;
}

export interface ServerPlaceholders {
  /** TODO(Kian): the Colyseus room the client joins to play. Not in the contract. */
  readonly queueRoomName: string;
  /**
   * TODO(Kian): how the client gets into that room: `joinOrCreate` (one room type that queues
   * players itself) or `join`/`create`. Not in the contract.
   */
  readonly joinMethod: "joinOrCreate" | "join" | "create";
  /** TODO(Kian): options passed when joining (the room's `onJoin`/`onAuth` options). Not in the contract. */
  readonly joinOptions: Readonly<Record<string, unknown>>;
  /**
   * Set as `client.auth.token` before joining, where the server's `onAuth` reads it. For now this
   * is the test server's guest login. With accounts it becomes the Supabase JWT (CLAUDE.md §15).
   * Null sends nothing.
   */
  readonly getAuthToken: () => Promise<string | null>;
}

export const SERVER_PLACEHOLDERS: ServerPlaceholders = {
  queueRoomName: "match",
  joinMethod: "joinOrCreate",
  joinOptions: {},
  getAuthToken: async () => guestToken(),
};

/** The pieces the SDK's `Client` takes instead of a URL string. */
export interface ServerEndpoint {
  readonly hostname: string;
  readonly secure: boolean;
  readonly port: number;
  readonly pathname: string;
}

const URL_PATTERN = /^(https?|wss?):\/\/([^/:?#\s]+)(?::(\d{1,5}))?(\/[^?#\s]*)?$/i;

/**
 * Parses the server URL without `new URL()`: React Native's URL only reads the hostname of http(s)
 * URLs, so the SDK's own parsing would lose the host of a ws:// URL on a device. Accepts
 * http(s):// and ws(s)://, an optional port and path. Query strings are not supported.
 */
export function parseServerUrl(value: string): ServerEndpoint | null {
  const match = URL_PATTERN.exec(value.trim());
  if (match === null) return null;
  const [, scheme = "", hostname = "", port, path = ""] = match;
  const secure = scheme.toLowerCase() === "https" || scheme.toLowerCase() === "wss";
  const portNumber = port === undefined ? (secure ? 443 : 80) : Number(port);
  if (portNumber < 1 || portNumber > 65535) return null;
  return { hostname, secure, port: portNumber, pathname: path.replace(/\/+$/, "") };
}
