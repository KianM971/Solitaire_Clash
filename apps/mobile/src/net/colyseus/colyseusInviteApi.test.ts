import { afterEach, describe, expect, it, vi } from "vitest";
import { createMatchClient } from "../../features/match/matchStore.ts";
import { ANSWER_LIMIT_MS, ColyseusInviteApi } from "./colyseusInviteApi.ts";
import type { RoomLike } from "./colyseusTransport.ts";
import type { ClientLike } from "./connectColyseus.ts";
import { MockRoom } from "./mockRoom.ts";

const ENDPOINT = { hostname: "192.168.1.20", secure: false, port: 2567, pathname: "" };
const CODE = "hT3_kQ9xLw2ZbN0aRfGm-A";

function setup(enter: () => Promise<RoomLike>) {
  const calls: { method: string; name: string; token: string | undefined; options: unknown }[] = [];
  const record = (method: string) => (name: string, options?: unknown) => {
    calls.push({ method, name, token: client.auth.token, options });
    return enter();
  };
  const client: ClientLike = {
    auth: { token: undefined },
    joinOrCreate: record("joinOrCreate"),
    join: record("join"),
    create: record("create"),
    joinById: record("joinById"),
  };
  const api = new ColyseusInviteApi(
    ENDPOINT,
    { getAuthToken: async () => "guest:Kim" },
    { createClient: () => client },
  );
  return { api, calls };
}

/** What the SDK throws when the server refuses to let someone in. */
const refusal = (code: number, message: string) => Object.assign(new Error(message), { code });

afterEach(() => {
  vi.useRealTimers();
});

describe("friend invites on the real server", () => {
  it("creates the room, logged in, and takes the code from inviteCreated", async () => {
    const room = new MockRoom();
    const { api, calls } = setup(async () => room);
    const created = api.createInvite();
    await vi.waitFor(() => expect(room.listenedTypes()).toContain("inviteCreated"));
    room.receive("inviteCreated", { code: CODE, expiresAt: 1 });
    const { invite, connection } = await created;
    expect(calls).toEqual([
      {
        method: "create",
        name: "friendMatch",
        token: "guest:Kim",
        options: { format: "single" },
      },
    ]);
    expect(invite).toEqual({ code: CODE, link: `solitaireclash://invite/${CODE}` });
    expect(connection.transport.status).toBe("connected");
    expect(room.sent).toEqual([]); // No joinQueue.
  });

  it("tells the server which format the host chose", async () => {
    const room = new MockRoom();
    const { api, calls } = setup(async () => room);
    const created = api.createInvite({ format: "timeLimit" });
    await vi.waitFor(() => expect(room.listenedTypes()).toContain("inviteCreated"));
    room.receive("inviteCreated", { code: CODE, expiresAt: 1 });
    await created;
    expect(calls[0]?.options).toEqual({ format: "timeLimit" });
  });

  it("joins the room by its code", async () => {
    const { api, calls } = setup(async () => new MockRoom());
    const { transport } = await api.joinInvite(CODE);
    expect(calls).toEqual([
      { method: "joinById", name: CODE, token: "guest:Kim", options: undefined },
    ]);
    expect(transport.status).toBe("connected");
  });

  it("lets the SDK reconnect right after joining, when a host leaves the app to share", async () => {
    const room = Object.assign(new MockRoom(), { reconnection: { minUptime: 5000 } });
    const { api } = setup(async () => room);
    await api.joinInvite(CODE);
    expect(room.reconnection.minUptime).toBe(0);
  });

  it("tells a waiting host that the invite expired", async () => {
    const room = new MockRoom();
    const { api } = setup(async () => room);
    const { transport } = await api.joinInvite(CODE);
    const client = createMatchClient(transport, { log: () => {} });
    client.waitForMatch();
    room.receive("error", { reason: "inviteExpired", fatal: true });
    room.end(4000);
    expect(client.store.getState()).toMatchObject({
      connection: "closed",
      serverError: "inviteExpired",
    });
  });

  it("passes on why the server refused", async () => {
    for (const reason of ["unauthorized", "matchFull", "alreadyInMatch"] as const) {
      const { api } = setup(async () => Promise.reject(refusal(526, reason)));
      await expect(api.joinInvite(CODE)).rejects.toMatchObject({ reason });
    }
    const gone = setup(async () => Promise.reject(refusal(522, `room "${CODE}" not found`)));
    await expect(gone.api.joinInvite(CODE)).rejects.toMatchObject({ reason: "notFound" });
    const offline = setup(async () => Promise.reject(new TypeError("Network request failed")));
    await expect(offline.api.createInvite()).rejects.toMatchObject({ reason: "unreachable" });
  });

  it("does not ask the server about something that is no code", async () => {
    const { api, calls } = setup(async () => new MockRoom());
    await expect(api.joinInvite("no")).rejects.toMatchObject({ reason: "invalidCode" });
    expect(calls).toEqual([]);
  });

  it("gives up on a server that does not answer, and leaves if it answers later", async () => {
    vi.useFakeTimers();
    const room = new MockRoom();
    let answer: (room: RoomLike) => void = () => {};
    const { api } = setup(() => new Promise((resolve) => (answer = resolve)));
    const result = expect(api.joinInvite(CODE)).rejects.toMatchObject({ reason: "unreachable" });
    await vi.advanceTimersByTimeAsync(ANSWER_LIMIT_MS);
    await result;
    answer(room);
    await vi.advanceTimersByTimeAsync(0);
    expect(room.leaveCalls).toEqual([true]);
  });
});
