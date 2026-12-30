import { describe, expect, it, vi } from "vitest";
import type { RoomLike } from "../colyseus/colyseusTransport.ts";
import type { ClientLike } from "../colyseus/connectColyseus.ts";
import { MockRoom } from "../colyseus/mockRoom.ts";
import { openColyseusAccount } from "./colyseusAccount.ts";

const ENDPOINT = { hostname: "game.example", secure: true, port: 443, pathname: "" };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function open(create: () => Promise<RoomLike>) {
  const rooms: string[] = [];
  const refuse = () => Promise.reject(new Error("wrong method"));
  const client: ClientLike = {
    auth: { token: undefined },
    joinOrCreate: refuse,
    join: refuse,
    joinById: refuse,
    create: (name) => {
      rooms.push(name);
      return create();
    },
  };
  const listener = { message: vi.fn(), closed: vi.fn() };
  const connection = openColyseusAccount(
    ENDPOINT,
    { getAuthToken: async () => "guest:Kim" },
    listener,
    { createClient: () => client, log: () => {} },
  );
  return { client, connection, listener, rooms };
}

describe("account room on the real server", () => {
  it("logs in, creates the room and passes messages on", async () => {
    const room = Object.assign(new MockRoom(), { reconnection: { minUptime: 1, enabled: true } });
    const { client, connection, listener, rooms } = open(async () => room);
    connection.send("claimDaily", {});
    await settle();
    expect(rooms).toEqual(["account"]);
    expect(client.auth.token).toBe("guest:Kim");
    // The SDK would try to get back into a room that is gone.
    expect(room.reconnection.enabled).toBe(false);

    connection.send("equip", { slot: "table", itemId: "table.felt" });
    expect(room.sent).toEqual([
      { type: "equip", payload: { slot: "table", itemId: "table.felt" } },
    ]);
    const error = { request: "equip", reason: "notOwned" };
    room.receive("accountError", error);
    expect(listener.message).toHaveBeenCalledExactlyOnceWith({
      name: "accountError",
      payload: error,
    });
  });

  it("reports a lost connection once", async () => {
    const room = new MockRoom();
    const { listener } = open(async () => room);
    await settle();
    room.drop();
    room.end(1006);
    room.receive("account", {});
    expect(listener.closed).toHaveBeenCalledTimes(1);
    expect(listener.message).not.toHaveBeenCalled();
  });

  it("reports a failed join", async () => {
    const { listener } = open(() => Promise.reject(new Error("no server")));
    await settle();
    expect(listener.closed).toHaveBeenCalledTimes(1);
  });

  it("leaves quietly, also while joining", async () => {
    const room = new MockRoom();
    const early = open(async () => room);
    early.connection.close();
    await settle();
    expect(room.leaveCalls).toEqual([true]);
    expect(early.listener.closed).not.toHaveBeenCalled();

    const other = new MockRoom();
    const { connection, listener } = open(async () => other);
    await settle();
    connection.close();
    expect(other.leaveCalls).toEqual([true]);
    expect(listener.closed).not.toHaveBeenCalled();
  });
});
