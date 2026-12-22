import type { AddressInfo } from "node:net";
import { matchMaker } from "@colyseus/core";
import type { Room } from "@colyseus/sdk";
import {
  ACCOUNT_ROOM,
  type AccountServerMessages,
  DEFAULT_COSMETICS,
} from "@solitaire-clash/shared";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { loadDevEconomyConfig } from "../economy/dev-config.ts";
import { createEconomy, createLedger, createMemoryStore, type Economy } from "../economy/index.ts";
import { draft, giveCoins } from "../economy/test-helpers.ts";
import { createGameServer } from "../index.ts";
import { DEFAULT_MATCH_CONFIG } from "../match/config.ts";
import { createDevServices } from "../match/dev-services.ts";
import { createClient } from "../match/test-helpers.ts";

const ledger = createLedger({ store: createMemoryStore() });
/** How many rooms are listening for changes right now. */
let watching = 0;
const realEconomy = createEconomy(loadDevEconomyConfig(), ledger);
const economy: Economy = {
  ...realEconomy,
  watchAccount(playerId, listener) {
    const stop = realEconomy.watchAccount(playerId, listener);
    watching++;
    return () => {
      watching--;
      stop();
    };
  },
};
const services = { ...createDevServices(), economy };
const server = createGameServer(services, DEFAULT_MATCH_CONFIG);
let port: number;

beforeAll(async () => {
  // Expected problems, such as refused logins, would hide real ones in the output.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  await server.listen(0, "127.0.0.1");
  const address = server.transport.server?.address() as AddressInfo;
  port = address.port;
});

afterAll(() => server.gracefullyShutdown(false));

type Received = {
  [T in keyof AccountServerMessages]: {
    readonly type: T;
    readonly message: AccountServerMessages[T];
  };
}[keyof AccountServerMessages];

/** Opens an account room and waits for the first `account`. */
async function open(name: string) {
  const room: Room = await createClient(port, name).create(ACCOUNT_ROOM);
  room.reconnection.enabled = false;
  const received: Received[] = [];
  const closeCodes: number[] = [];
  room.onMessage("*", (type, message) => {
    received.push({ type, message } as Received);
  });
  room.onLeave((code) => {
    closeCodes.push(code);
  });
  const accounts = () => received.flatMap((item) => (item.type === "account" ? item.message : []));
  /** Waits until this many accounts have arrived, and returns the last one. */
  const waitForAccount = (count: number) =>
    vi.waitFor(
      () => {
        expect(accounts()).toHaveLength(count);
        return accounts()[count - 1] as AccountServerMessages["account"];
      },
      { timeout: 4_000, interval: 2 },
    );
  await waitForAccount(1);
  return { room, received, closeCodes, accounts, waitForAccount };
}

test("sends the account after joining and when asked", async () => {
  const anna = await open("first");
  const [account] = anna.accounts();
  expect(account).toEqual({
    serverTime: expect.any(Number),
    balances: { coins: 0, gems: 0, xp: 0 },
    items: [],
    equipped: DEFAULT_COSMETICS,
    daily: {
      day: 1,
      claimable: false,
      nextClaimAt: expect.any(Number),
      days: expect.any(Array),
    },
    shop: [],
  });
  const { serverTime = 0, daily } = account ?? {};
  expect(Math.abs(serverTime - Date.now())).toBeLessThan(2_000);
  expect(daily?.nextClaimAt).toBeGreaterThan(serverTime);
  expect(daily?.days).toHaveLength(7);

  anna.room.send("getAccount", {});
  expect((await anna.waitForAccount(2)).serverTime).toBeGreaterThanOrEqual(serverTime);
});

test("a change made elsewhere reaches every room of that player and nobody else", async () => {
  const [phone, tablet, ben] = [await open("anna"), await open("anna"), await open("ben")];
  expect(phone.room.roomId).not.toBe(tablet.room.roomId);
  await economy.grantReward({
    playerId: "guest-anna",
    reason: "matchPlayed",
    rewardId: "friend.single.win",
    matchId: "a match",
  });
  for (const device of [phone, tablet]) {
    expect((await device.waitForAccount(2)).balances).toEqual({ coins: 50, gems: 0, xp: 20 });
  }
  // Ben has heard nothing: the answer to his own question is only his second account.
  ben.room.send("getAccount", {});
  expect((await ben.waitForAccount(2)).balances.coins).toBe(0);
});

test("many changes at once arrive in order, ending with the newest account", async () => {
  const anna = await open("busy");
  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      ledger.apply(draft("guest-busy", `busy ${index}`, [{ currency: "coins", amount: 1 }])),
    ),
  );
  expect((await anna.waitForAccount(21)).balances.coins).toBe(20);
  const coins = anna.accounts().map(({ balances }) => balances.coins);
  expect(coins).toEqual([...coins].sort((a, b) => a - b));
});

test("a failed or undone change sends nothing", async () => {
  const anna = await open("poor");
  await expect(
    economy.buyProduct({ playerId: "guest-poor", purchaseId: "p", productId: "back.felt" }),
  ).rejects.toMatchObject({ code: "insufficientFunds" });
  await expect(
    ledger.store.transaction(async (tx) => {
      await ledger.applyIn(
        tx,
        draft("guest-poor", "undone", [{ currency: "coins", amount: 1_000 }]),
      );
      throw new Error("undone");
    }),
  ).rejects.toThrow("undone");
  anna.room.send("getAccount", {});
  expect((await anna.waitForAccount(2)).balances.coins).toBe(0);
});

test("a missing or bad login is refused", async () => {
  await expect(createClient(port, "not a name").create(ACCOUNT_ROOM)).rejects.toThrow(
    "unauthorized",
  );
  const stranger = createClient(port, "carl");
  stranger.auth.token = undefined as never;
  await expect(stranger.create(ACCOUNT_ROOM)).rejects.toThrow("unauthorized");
});

test("nobody else can enter an account room", async () => {
  const { room } = await open("anna");
  await expect(createClient(port, "ben").joinById(room.roomId)).rejects.toThrow();
  await expect(createClient(port, "anna").joinById(room.roomId)).rejects.toThrow();
  await expect(createClient(port, "ben").join(ACCOUNT_ROOM)).rejects.toThrow();
});

test("nothing is left behind after a room closes", async () => {
  const before = { watching, rooms: (await matchMaker.query({ name: ACCOUNT_ROOM })).length };
  const left = await open("leaver");
  const lost = await open("leaver");
  expect(watching).toBe(before.watching + 2);
  await left.room.leave();
  // As if the phone had lost its connection. The room does not wait for it to come back.
  await lost.room.leave(false);
  await vi.waitFor(async () => {
    const rooms = (await matchMaker.query({ name: ACCOUNT_ROOM })).length;
    expect({ watching, rooms }).toEqual(before);
  });
  await giveCoins(ledger, "guest-leaver", 5);
  expect([left.accounts(), lost.accounts()].map(({ length }) => length)).toEqual([1, 1]);
});

test("junk messages change nothing, and nothing can be claimed, bought or equipped yet", async () => {
  const anna = await open("junk");
  const garbage = [undefined, null, 1, "x", [], {}, { productId: 5 }, { slot: "table" }];
  for (const type of ["hack", "account", "economyEvent", "move", 7]) {
    for (const payload of garbage) anna.room.send(type, payload);
  }
  for (const type of ["claimDaily", "buyProduct", "equip"]) {
    anna.room.send(type, null);
    anna.room.send(type, { purchaseId: "p", productId: "back.felt", slot: "x", itemId: "y" });
  }
  anna.room.send("getAccount", "junk");
  const { balances, items } = await anna.waitForAccount(2);
  expect({ balances, items }).toEqual({ balances: { coins: 0, gems: 0, xp: 0 }, items: [] });
  const claim = { request: "claimDaily", reason: "notClaimable" };
  const buy = { request: "buyProduct", reason: "notFound" };
  const equip = { request: "equip", reason: "notFound" };
  const errors = anna.received.filter(({ type }) => type === "accountError");
  expect(errors.map(({ message }) => message)).toEqual([claim, claim, buy, buy, equip, equip]);
  expect(anna.received).toHaveLength(errors.length + 2);
  expect(anna.closeCodes).toEqual([]);
});

test("a client that floods the server is disconnected", async () => {
  const anna = await open("flood");
  for (let count = 0; count < 500; count++) anna.room.send("getAccount", {});
  await vi.waitFor(() => expect(anna.closeCodes).toEqual([4002]), { timeout: 3_000 });
});

test("a player whose account cannot be read gets an error and can ask again", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  const anna = await open("unlucky");
  const read = vi.spyOn(economy, "getAccount").mockRejectedValueOnce(new Error("No database"));
  anna.room.send("getAccount", {});
  await vi.waitFor(() =>
    expect(anna.received.at(-1)).toEqual({
      type: "accountError",
      message: { request: "getAccount", reason: "internal" },
    }),
  );
  read.mockRestore();
  anna.room.send("getAccount", {});
  await anna.waitForAccount(2);
});
