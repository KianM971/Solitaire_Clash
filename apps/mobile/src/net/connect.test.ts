import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClientLike } from "./colyseus/connectColyseus.ts";
import { MockRoom } from "./colyseus/mockRoom.ts";
import {
  accountDevHooks,
  connectToMatch,
  createInviteApi,
  hasPublicQueue,
  openAccount,
  resolveServerTarget,
} from "./connect.ts";
import { guestName } from "./guestLogin.ts";
import { parseServerUrl, type ServerPlaceholders } from "./serverConfig.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function mockClient(room = new MockRoom()) {
  const calls: { method: string; roomName: string; options: unknown }[] = [];
  const client: ClientLike = {
    auth: { token: undefined },
    joinOrCreate: async (roomName, options) => {
      calls.push({ method: "joinOrCreate", roomName, options });
      return room;
    },
    join: async (roomName, options) => {
      calls.push({ method: "join", roomName, options });
      return room;
    },
    create: async (roomName, options) => {
      calls.push({ method: "create", roomName, options });
      return room;
    },
    joinById: async (roomName, options) => {
      calls.push({ method: "joinById", roomName, options });
      return room;
    },
  };
  return { client, calls, room };
}

const ENDPOINT = { hostname: "game.example", secure: true, port: 443, pathname: "" };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("server URL", () => {
  it("parses http(s) and ws(s) URLs with port and path", () => {
    expect(parseServerUrl("https://game.example")).toEqual(ENDPOINT);
    expect(parseServerUrl("ws://192.168.1.20:2567")).toEqual({
      hostname: "192.168.1.20",
      secure: false,
      port: 2567,
      pathname: "",
    });
    expect(parseServerUrl(" wss://game.example/colyseus/ ")).toEqual({
      ...ENDPOINT,
      pathname: "/colyseus",
    });
  });

  it("rejects anything else", () => {
    for (const value of ["game.example", "ftp://x", "https://", "https://a b", "http://x:99999"]) {
      expect(parseServerUrl(value)).toBeNull();
    }
  });
});

describe("fake or real server", () => {
  it("uses the fake server when the URL is unset or blank", () => {
    expect(resolveServerTarget(undefined)).toEqual({ kind: "fake" });
    expect(resolveServerTarget("  ")).toEqual({ kind: "fake" });
  });

  it("uses the real server when the URL is set", () => {
    expect(resolveServerTarget("https://game.example")).toEqual({
      kind: "colyseus",
      endpoint: ENDPOINT,
    });
  });

  it("reads EXPO_PUBLIC_SERVER_URL", () => {
    vi.stubEnv("EXPO_PUBLIC_SERVER_URL", "http://localhost:2567");
    expect(resolveServerTarget()).toEqual({
      kind: "colyseus",
      endpoint: { hostname: "localhost", secure: false, port: 2567, pathname: "" },
    });
    vi.stubEnv("EXPO_PUBLIC_SERVER_URL", "");
    expect(resolveServerTarget()).toEqual({ kind: "fake" });
  });

  it("throws on a URL that is set but wrong, instead of falling back", () => {
    expect(() => resolveServerTarget("game.example")).toThrow(/EXPO_PUBLIC_SERVER_URL/);
  });

  it("gives the fake server's dev hooks only for the fake server", () => {
    const fake = connectToMatch({ target: { kind: "fake" } });
    expect(fake.dev).not.toBeNull();
    expect(fake.transport.status).toBe("connected");
    fake.transport.leave();

    const { client } = mockClient();
    const real = connectToMatch({
      target: { kind: "colyseus", endpoint: ENDPOINT },
      colyseus: { createClient: () => client },
    });
    expect(real.dev).toBeNull();
    expect(real.transport.status).toBe("connecting");
    real.transport.leave();
  });

  it("joins the configured room with the configured options and token", async () => {
    const { client, calls, room } = mockClient();
    const endpoints: unknown[] = [];
    const config: ServerPlaceholders = {
      queueRoomName: "queue",
      joinMethod: "join",
      joinOptions: { region: "fra" },
      getAuthToken: async () => "jwt-123",
    };
    const { transport } = connectToMatch({
      target: { kind: "colyseus", endpoint: ENDPOINT },
      server: config,
      colyseus: {
        createClient: (endpoint) => {
          endpoints.push(endpoint);
          return client;
        },
      },
    });
    await settle();
    expect(endpoints).toEqual([ENDPOINT]);
    expect(calls).toEqual([{ method: "join", roomName: "queue", options: { region: "fra" } }]);
    expect(client.auth.token).toBe("jwt-123");
    expect(transport.status).toBe("connected");
    transport.send("clockSync", { clientSentAt: 5 });
    expect(room.sent).toEqual([{ type: "clockSync", payload: { clientSentAt: 5 } }]);
  });

  it("logs in as a guest until there are accounts", async () => {
    const { client } = mockClient();
    connectToMatch({
      target: { kind: "colyseus", endpoint: ENDPOINT },
      colyseus: { createClient: () => client },
    });
    await settle();
    expect(client.auth.token).toBe(`guest:${guestName()}`);
  });

  it("offers the public queue only where there is one", () => {
    expect(hasPublicQueue({ kind: "fake" })).toBe(true);
    expect(hasPublicQueue({ kind: "colyseus", endpoint: ENDPOINT })).toBe(false);
  });

  it("picks the invite API the same way", async () => {
    const { client, calls } = mockClient();
    const real = createInviteApi({
      target: { kind: "colyseus", endpoint: ENDPOINT },
      colyseus: { createClient: () => client },
    });
    const joined = await real.joinInvite("ABCD12");
    expect(calls).toEqual([{ method: "joinById", roomName: "ABCD12", options: undefined }]);
    joined.transport.leave();

    const fake = createInviteApi({ target: { kind: "fake" } });
    const { invite, connection } = await fake.createInvite();
    expect(invite.link).toBe(`solitaireclash://invite/${invite.code}`);
    connection.transport.leave();
  });

  it("picks the account room the same way", async () => {
    const { client, calls } = mockClient();
    const target = { kind: "colyseus", endpoint: ENDPOINT } as const;
    const listener = { message: vi.fn(), closed: vi.fn() };
    openAccount(listener, { target, colyseus: { createClient: () => client } }).close();
    await settle();
    expect(calls).toEqual([{ method: "create", roomName: "account", options: undefined }]);
    expect(client.auth.token).toBe(`guest:${guestName()}`);
    expect(accountDevHooks(target)).toBeNull();

    const fake = openAccount(listener, { target: { kind: "fake" } });
    await vi.waitFor(() => expect(listener.message).toHaveBeenCalled());
    fake.close();
    expect(accountDevHooks({ kind: "fake" })).not.toBeNull();
  });
});
