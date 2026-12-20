import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClientLike } from "./colyseus/connectColyseus.ts";
import { MockRoom } from "./colyseus/mockRoom.ts";
import { connectToMatch, createInviteApi, resolveServerTarget } from "./connect.ts";
import { NotInContractError } from "./invite/inviteApi.ts";
import { parseServerUrl, SERVER_PLACEHOLDERS, type ServerPlaceholders } from "./serverConfig.ts";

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

  it("sends no token while the placeholder has none", async () => {
    const { client, calls } = mockClient();
    connectToMatch({
      target: { kind: "colyseus", endpoint: ENDPOINT },
      colyseus: { createClient: () => client },
    });
    await settle();
    expect(client.auth.token).toBeUndefined();
    expect(calls).toEqual([
      {
        method: SERVER_PLACEHOLDERS.joinMethod,
        roomName: SERVER_PLACEHOLDERS.queueRoomName,
        options: {},
      },
    ]);
  });

  it("picks the invite API the same way", async () => {
    const real = createInviteApi({ target: { kind: "colyseus", endpoint: ENDPOINT } });
    await expect(real.createInvite()).rejects.toBeInstanceOf(NotInContractError);
    await expect(real.joinInvite("ABCD12")).rejects.toThrow(/not defined in the contract yet/);

    const fake = createInviteApi({ target: { kind: "fake" } });
    const { invite, connection } = await fake.createInvite();
    expect(invite.link).toBe(`solitaireclash://invite/${invite.code}`);
    connection.transport.leave();
  });
});
