import type { AddressInfo } from "node:net";
import { matchMaker } from "@colyseus/core";
import type { Room } from "@colyseus/sdk";
import {
  ACCOUNT_ROOM,
  type AccountServerMessages,
  DEFAULT_COSMETICS,
} from "@solitaire-clash/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { loadDevEconomyConfig } from "../economy/dev-config.ts";
import { createEconomy, createLedger, createMemoryStore, type Economy } from "../economy/index.ts";
import { draft, giveCoins } from "../economy/test-helpers.ts";
import { createGameServer } from "../index.ts";
import { DEFAULT_MATCH_CONFIG } from "../match/config.ts";
import { createDevServices } from "../match/dev-services.ts";
import { createClient } from "../match/test-helpers.ts";

// Looks up `Date.now` every time, so that tests can replace it.
const ledger = createLedger({ store: createMemoryStore(), now: () => Date.now() });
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
      claimable: true,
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

test("junk messages change nothing, and nothing can be bought or equipped yet", async () => {
  const anna = await open("junk");
  const garbage = [undefined, null, 1, "x", [], {}, { productId: 5 }, { slot: "table" }];
  for (const type of ["hack", "account", "economyEvent", "move", 7]) {
    for (const payload of garbage) anna.room.send(type, payload);
  }
  for (const type of ["buyProduct", "equip"]) {
    anna.room.send(type, null);
    anna.room.send(type, { purchaseId: "p", productId: "back.felt", slot: "x", itemId: "y" });
  }
  anna.room.send("getAccount", "junk");
  const { balances, items } = await anna.waitForAccount(2);
  expect({ balances, items }).toEqual({ balances: { coins: 0, gems: 0, xp: 0 }, items: [] });
  const buy = { request: "buyProduct", reason: "notFound" };
  const equip = { request: "equip", reason: "notFound" };
  const errors = anna.received.filter(({ type }) => type === "accountError");
  expect(errors.map(({ message }) => message)).toEqual([buy, buy, equip, equip]);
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

describe("claiming the daily reward", () => {
  const DAY_MS = 24 * 60 * 60_000;
  const MIDNIGHT = Date.UTC(2027, 0, 1);
  const REFUSED = {
    type: "accountError",
    message: { request: "claimDaily", reason: "notClaimable" },
  };
  let time: number;

  beforeEach(() => {
    time = MIDNIGHT - 1;
    vi.spyOn(Date, "now").mockImplementation(() => time);
  });

  // Not all mocks: the ones that keep the output quiet stay.
  afterEach(() => {
    vi.mocked(Date.now).mockRestore();
  });

  const events = ({ received }: { received: Received[] }) =>
    received.flatMap((item) => (item.type === "economyEvent" ? item.message : []));

  test("pays once a day and sends the event and the new account", async () => {
    const anna = await open("daily");
    expect(anna.accounts()[0]).toMatchObject({
      serverTime: MIDNIGHT - 1,
      daily: { day: 1, claimable: true, nextClaimAt: MIDNIGHT },
    });
    // What the client sends along does not matter.
    anna.room.send("claimDaily", { day: 7 });
    expect(await anna.waitForAccount(2)).toMatchObject({
      serverTime: MIDNIGHT - 1,
      balances: { coins: 25 },
      daily: { day: 2, claimable: false, nextClaimAt: MIDNIGHT },
    });
    await vi.waitFor(() => expect(events(anna)).toHaveLength(1));
    expect(events(anna)[0]).toMatchObject({
      type: "rewardGranted",
      reason: "streak",
      changes: [{ currency: "coins", amount: 25 }],
      balances: { coins: 25 },
    });

    anna.room.send("claimDaily", null);
    await vi.waitFor(() => expect(anna.received.at(-1)).toEqual(REFUSED));

    time = MIDNIGHT;
    anna.room.send("claimDaily", {});
    expect(await anna.waitForAccount(3)).toMatchObject({
      serverTime: MIDNIGHT,
      balances: { coins: 60 },
      daily: { day: 3, claimable: false, nextClaimAt: MIDNIGHT + DAY_MS },
    });
  });

  test("two claims at once in one room pay once", async () => {
    const anna = await open("double");
    anna.room.send("claimDaily", {});
    anna.room.send("claimDaily", {});
    await vi.waitFor(() => expect(anna.received).toContainEqual(REFUSED));
    expect((await anna.waitForAccount(2)).balances.coins).toBe(25);
    await vi.waitFor(() => expect(events(anna)).toHaveLength(1));
    expect(anna.received).toHaveLength(4);
  });

  test("two claims at once from two devices pay once, and both see the new account", async () => {
    const devices = [await open("devices"), await open("devices")];
    for (const { room } of devices) room.send("claimDaily", {});
    for (const device of devices) {
      expect(await device.waitForAccount(2)).toMatchObject({
        balances: { coins: 25 },
        daily: { day: 2, claimable: false },
      });
      // Two accounts, and either the event or the refusal.
      await vi.waitFor(() => expect(device.received).toHaveLength(3));
    }
    const received = devices.flatMap((device) => device.received);
    expect(received.filter(({ type }) => type === "economyEvent")).toHaveLength(1);
    expect(received.filter(({ type }) => type === "accountError")).toEqual([REFUSED]);
  });

  test("a claim before midnight that is saved after it counts for the day before", async () => {
    const anna = await open("midnight");
    const claim = vi.spyOn(economy, "claimDailyReward").mockImplementationOnce((...request) => {
      time = MIDNIGHT;
      return realEconomy.claimDailyReward(...request);
    });
    anna.room.send("claimDaily", {});
    expect(await anna.waitForAccount(2)).toMatchObject({
      serverTime: MIDNIGHT,
      balances: { coins: 25 },
      daily: { day: 2, claimable: true, nextClaimAt: MIDNIGHT + DAY_MS },
    });
    await vi.waitFor(() => expect(events(anna)[0]?.createdAt).toBe(MIDNIGHT));
    claim.mockRestore();
  });

  test("the day changing while an account is read does not mix two days", async () => {
    const anna = await open("reading");
    const read = vi.spyOn(economy, "getAccount").mockImplementationOnce((playerId) => {
      time = MIDNIGHT;
      return realEconomy.getAccount(playerId);
    });
    anna.room.send("getAccount", {});
    expect(await anna.waitForAccount(2)).toMatchObject({
      serverTime: MIDNIGHT - 1,
      daily: { nextClaimAt: MIDNIGHT },
    });
    read.mockRestore();
  });

  test("an unexpected problem is logged and reported, and the player can try again", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const anna = await open("broken");
    const claim = vi
      .spyOn(economy, "claimDailyReward")
      .mockRejectedValueOnce(new Error("No database"));
    anna.room.send("claimDaily", {});
    await vi.waitFor(() =>
      expect(anna.received.at(-1)).toEqual({
        type: "accountError",
        message: { request: "claimDaily", reason: "internal" },
      }),
    );
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    claim.mockRestore();
    anna.room.send("claimDaily", {});
    expect((await anna.waitForAccount(2)).balances.coins).toBe(25);
  });
});
