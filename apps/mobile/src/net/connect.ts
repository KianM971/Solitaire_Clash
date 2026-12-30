/**
 * The one place that decides which server the app talks to: the real Colyseus server when
 * EXPO_PUBLIC_SERVER_URL is set, the in-process fake server otherwise.
 *
 * This is the only file that may import the fake servers: src/net/fake/ and account/fakeAccount.ts.
 */
import type {
  AccountConnection,
  AccountDevHooks,
  AccountListener,
} from "./account/accountConnection.ts";
import { openColyseusAccount } from "./account/colyseusAccount.ts";
import { FakeAccountServer } from "./account/fakeAccount.ts";
import { ColyseusInviteApi } from "./colyseus/colyseusInviteApi.ts";
import { type ColyseusDeps, connectColyseus } from "./colyseus/connectColyseus.ts";
import { FakeInviteApi, type FakeInviteOptions } from "./fake/fakeInviteApi.ts";
import { createFakeConnection, type FakeConnectionOptions } from "./fake/fakeTransport.ts";
import { ghostRaceOptions } from "./ghostRace.ts";
import { guestName } from "./guestLogin.ts";
import type { InviteApi } from "./invite/inviteApi.ts";
import {
  parseServerUrl,
  SERVER_HAS_QUEUE,
  SERVER_PLACEHOLDERS,
  type ServerEndpoint,
  type ServerPlaceholders,
  serverUrlFromEnv,
} from "./serverConfig.ts";
import type { MatchConnection } from "./transport.ts";

export type ServerTarget =
  { readonly kind: "fake" } | { readonly kind: "colyseus"; readonly endpoint: ServerEndpoint };

/**
 * Unset or blank means the fake server. A value that is not a server URL throws, so a typo never
 * silently falls back to the fake server.
 */
export function resolveServerTarget(url: string | undefined = serverUrlFromEnv()): ServerTarget {
  if (url === undefined || url.trim() === "") return { kind: "fake" };
  const endpoint = parseServerUrl(url);
  if (endpoint === null) {
    throw new Error(
      `EXPO_PUBLIC_SERVER_URL is not a server URL: "${url}". Use http(s):// or ws(s)://host[:port].`,
    );
  }
  return { kind: "colyseus", endpoint };
}

export interface ConnectOptions {
  /** Defaults to the one from EXPO_PUBLIC_SERVER_URL. */
  readonly target?: ServerTarget;
  /** Used only by the fake server. */
  readonly fake?: FakeConnectionOptions;
  /** Used only by the real server. Defaults to the placeholders in serverConfig.ts. */
  readonly server?: ServerPlaceholders;
  /** Used only by the real server. For tests. */
  readonly colyseus?: ColyseusDeps;
}

export function connectToMatch(options: ConnectOptions = {}): MatchConnection {
  const target = options.target ?? resolveServerTarget();
  if (target.kind === "colyseus") {
    return connectColyseus(
      target.endpoint,
      options.server ?? SERVER_PLACEHOLDERS,
      options.colyseus ?? {},
    );
  }
  const { transport, dev } = createFakeConnection(options.fake);
  return { transport, dev };
}

/**
 * A new player's first race. Always on the phone, whichever server is set: the real one has no
 * ghosts yet, and this must work offline.
 */
export function connectToGhostRace(): MatchConnection {
  const { transport, dev } = createFakeConnection(ghostRaceOptions());
  return { transport, dev };
}

export interface InviteApiOptions {
  readonly target?: ServerTarget;
  /** Used only by the fake server. */
  readonly fake?: FakeInviteOptions;
  /** Used only by the real server. For tests. */
  readonly colyseus?: ColyseusDeps;
}

export function createInviteApi(options: InviteApiOptions = {}): InviteApi {
  const target = options.target ?? resolveServerTarget();
  return target.kind === "colyseus"
    ? new ColyseusInviteApi(target.endpoint, SERVER_PLACEHOLDERS, options.colyseus)
    : new FakeInviteApi(options.fake);
}

/** Whether "Find a match" can work: the real server has only friend matches so far. */
export function hasPublicQueue(target: ServerTarget = resolveServerTarget()): boolean {
  return target.kind === "fake" || SERVER_HAS_QUEUE;
}

/** Whether players log in with a guest name they can choose. The fake server has no login. */
export function usesGuestLogin(target: ServerTarget = resolveServerTarget()): boolean {
  return target.kind === "colyseus";
}

/** One for the whole app, so that a new connection finds the same coins and items. */
const fakeAccounts = new FakeAccountServer();

export interface AccountOptions {
  readonly target?: ServerTarget;
  /** Used only by the real server. For tests. */
  readonly colyseus?: ColyseusDeps;
}

/** Joins the account room as the current guest. */
export function openAccount(
  listener: AccountListener,
  options: AccountOptions = {},
): AccountConnection {
  const target = options.target ?? resolveServerTarget();
  return target.kind === "colyseus"
    ? openColyseusAccount(target.endpoint, SERVER_PLACEHOLDERS, listener, options.colyseus)
    : fakeAccounts.open(guestName(), listener);
}

/** Null for a real server. */
export function accountDevHooks(
  target: ServerTarget = resolveServerTarget(),
): AccountDevHooks | null {
  return target.kind === "fake" ? fakeAccounts : null;
}
