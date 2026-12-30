import type { AddressInfo } from "node:net";
import { matchMaker } from "@colyseus/core";
import type { Room } from "@colyseus/sdk";
import {
  ACCOUNT_ROOM,
  type AccountServerMessages,
  COSMETICS,
  DEFAULT_COSMETICS,
  parsePlayerName,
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
/** What each cosmetic costs. */
const PRICE = realEconomy.shop[0]?.price.amount ?? 0;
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
    profile: {
      playerId: "guest-first",
      displayName: "first",
      isGuest: true,
      canChangeName: true,
    },
    balances: { coins: 0, gems: 0, xp: 0 },
    items: [],
    equipped: DEFAULT_COSMETICS,
    daily: {
      day: 1,
      claimable: true,
      nextClaimAt: expect.any(Number),
      days: expect.any(Array),
    },
    shop: COSMETICS.filter(({ isDefault }) => !isDefault).map(({ itemId }) => ({
      productId: itemId,
      itemId,
      price: { currency: "coins", amount: PRICE },
    })),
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

test("junk messages change nothing, and bad requests are refused without an error in the log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const anna = await open("junk");
  await giveCoins(ledger, "guest-junk", 5_000);
  await anna.waitForAccount(2);
  const garbage = [undefined, null, 1, "x", [], {}, { productId: 5 }, { slot: "table" }];
  for (const type of ["hack", "account", "economyEvent", "move", 7]) {
    for (const payload of garbage) anna.room.send(type, payload);
  }
  const long = "x".repeat(101);
  const badIds = [undefined, null, 5, "", long, ["back.felt"], { length: 1 }];
  const names = ["constructor", "__proto__", "toString"];
  const badRequests = {
    buyProduct: [
      ...garbage,
      ...badIds.map((purchaseId) => ({ purchaseId, productId: "back.felt" })),
      ...[...badIds, ...names, "back.brass", "unknown"].map((productId) => ({
        purchaseId: "p",
        productId,
      })),
    ],
    equip: [
      ...garbage,
      ...[...badIds, ...names, "cardback"].map((slot) => ({ slot, itemId: "back.brass" })),
      ...[...badIds, ...names, "unknown", "table.black", "table.felt"].map((itemId) => ({
        slot: "cardBack",
        itemId,
      })),
    ],
  };
  for (const [request, payloads] of Object.entries(badRequests)) {
    const before = anna.received.length;
    for (const payload of payloads) anna.room.send(request, payload);
    await vi.waitFor(() => expect(anna.received).toHaveLength(before + payloads.length));
    for (const answer of anna.received.slice(before)) {
      expect(answer).toEqual({ type: "accountError", message: { request, reason: "notFound" } });
    }
  }
  anna.room.send("getAccount", "junk");
  const { balances, items, equipped } = await anna.waitForAccount(3);
  expect({ balances, items, equipped }).toEqual({
    balances: { coins: 5_000, gems: 0, xp: 0 },
    items: [],
    equipped: DEFAULT_COSMETICS,
  });
  expect(anna.closeCodes).toEqual([]);
  expect(log).not.toHaveBeenCalled();
  log.mockRestore();
});

describe("the player's name", () => {
  const refusal = (reason: string) => ({
    type: "accountError",
    message: { request: "setDisplayName", reason },
  });
  const change = (device: Awaited<ReturnType<typeof open>>, displayName: unknown) =>
    device.room.send("setDisplayName", { displayName });

  test("a name that is not allowed is refused and does not use up the change", async () => {
    const anna = await open("picky");
    const payloads = [undefined, null, 5, {}, "Anna", ["Anna"]];
    const names = [5, null, "", "ab", "a\nbc", " ab ", "x".repeat(21), "a\u202ebc", ["Anna"]];
    for (const payload of payloads) anna.room.send("setDisplayName", payload);
    for (const name of names) change(anna, name);
    const count = payloads.length + names.length;
    await vi.waitFor(() => expect(anna.received).toHaveLength(1 + count));
    expect(anna.received.slice(1)).toEqual(Array(count).fill(refusal("invalidName")));
    change(anna, "  Änna   B 🂡 ");
    expect((await anna.waitForAccount(2)).profile).toEqual({
      playerId: "guest-picky",
      displayName: "Änna B 🂡",
      isGuest: true,
      canChangeName: false,
    });
  });

  test("it can be changed once, on every device together", async () => {
    const [phone, tablet] = [await open("namer"), await open("namer")];
    // The name the player has already uses nothing up.
    change(phone, "namer");
    for (const device of [phone, tablet]) {
      expect((await device.waitForAccount(2)).profile.canChangeName).toBe(true);
    }
    change(phone, "Anna");
    for (const device of [phone, tablet]) {
      const { profile } = await device.waitForAccount(3);
      expect(profile).toMatchObject({ displayName: "Anna", canChangeName: false });
    }
    change(tablet, "Berta");
    await vi.waitFor(() => expect(tablet.received.at(-1)).toEqual(refusal("nameAlreadyChanged")));
    // As after a lost answer.
    change(tablet, " Anna ");
    expect((await tablet.waitForAccount(4)).profile.displayName).toBe("Anna");
    const later = await open("namer");
    expect(later.accounts()[0]?.profile).toMatchObject({
      displayName: "Anna",
      canChangeName: false,
    });
  });

  test("the test server gives a longer name to a guest whose name is too short", async () => {
    for (const [guest, displayName] of [
      ["A", "Player-A"],
      ["Al", "Player-Al"],
      ["Ali", "Ali"],
    ] as const) {
      const [account] = (await open(guest)).accounts();
      expect(account?.profile).toMatchObject({ playerId: `guest-${guest}`, displayName });
      expect(parsePlayerName(displayName)).toBe(displayName);
    }
  });
});

test("deleting the account closes every room of the player, and nobody can use it again", async () => {
  const [phone, tablet, ben] = [await open("gone"), await open("gone"), await open("ben")];
  // Whatever comes with it does not matter, and a second tap does no harm.
  phone.room.send("deleteAccount", null);
  phone.room.send("deleteAccount", { playerId: "guest-ben" });
  for (const device of [phone, tablet]) {
    await vi.waitFor(() => expect(device.closeCodes).toEqual([4000]));
    expect(device.received.map(({ type }) => type)).toEqual(["account", "accountDeleted"]);
  }
  await expect(createClient(port, "gone").create(ACCOUNT_ROOM)).rejects.toThrow("unauthorized");
  await expect(createClient(port, "gone").create("friendMatch")).rejects.toThrow("unauthorized");
  ben.room.send("getAccount", {});
  await ben.waitForAccount(2);
});

test("nothing follows the news that the account is deleted", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const phone = await open("eager");
  phone.room.send("deleteAccount", {});
  for (let count = 0; count < 20; count++) phone.room.send("getAccount", {});
  await vi.waitFor(() => expect(phone.closeCodes).toEqual([4000]));
  expect(phone.received.at(-1)?.type).toBe("accountDeleted");
  log.mockRestore();
});

test("a closed room is forgotten", async () => {
  const [left, stays] = [await open("leaver"), await open("leaver")];
  const before = watching;
  await left.room.leave();
  await vi.waitFor(() => expect(watching).toBe(before - 1));
  const getProfile = vi.spyOn(services.accounts, "getProfile");
  stays.room.send("setDisplayName", { displayName: "Leaver" });
  await stays.waitForAccount(2);
  expect(getProfile).toHaveBeenCalledOnce();
  getProfile.mockRestore();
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

describe("buying and equipping cosmetics", () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    log = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    log.mockRestore();
  });

  const felt = { purchaseId: "p1", productId: "back.felt" };
  const refusal = (request: string, reason: string) => ({
    type: "accountError",
    message: { request, reason },
  });

  /** Opens a room for a player with these coins. */
  async function openWith(name: string, coins: number) {
    await giveCoins(ledger, `guest-${name}`, coins);
    return open(name);
  }

  /** Everything after the first account, once this many messages have arrived and no more follow. */
  async function answers(device: Awaited<ReturnType<typeof open>>, count: number) {
    await vi.waitFor(() => expect(device.received.length).toBeGreaterThan(count));
    // Every answer to an earlier message would arrive before the answer to this one.
    device.room.send("getAccount", {});
    await vi.waitFor(() => expect(device.received.length).toBeGreaterThan(count + 1));
    expect(device.received).toHaveLength(count + 2);
    return device.received.slice(1, -1);
  }
  const typesOf = (list: Received[]) => list.map(({ type }) => type).sort();

  test("a purchase sends the event and the new account, once each", async () => {
    const anna = await openWith("buyer", PRICE + 200);
    anna.room.send("buyProduct", felt);
    expect(typesOf(await answers(anna, 2))).toEqual(["account", "economyEvent"]);
    expect(anna.accounts()[1]).toMatchObject({
      balances: { coins: 200 },
      items: [{ itemId: "back.felt", count: 1 }],
      equipped: DEFAULT_COSMETICS,
    });
    // It stays in the list.
    expect(anna.accounts()[1]?.shop).toEqual(anna.accounts()[0]?.shop);
  });

  test("too few coins", async () => {
    const anna = await openWith("short", PRICE - 1);
    anna.room.send("buyProduct", felt);
    expect(await answers(anna, 1)).toEqual([refusal("buyProduct", "insufficientFunds")]);
    expect(anna.accounts().at(-1)).toMatchObject({ balances: { coins: PRICE - 1 }, items: [] });
    expect(log).not.toHaveBeenCalled();
  });

  test("a repeated purchase gets the original event and an account, and costs nothing", async () => {
    const anna = await openWith("repeat", 2_000);
    anna.room.send("buyProduct", felt);
    await answers(anna, 2);
    const again = await open("repeat");
    again.room.send("buyProduct", felt);
    const answer = await answers(again, 2);
    expect(typesOf(answer)).toEqual(["account", "economyEvent"]);
    expect(answer.find(({ type }) => type === "economyEvent")).toEqual(
      anna.received.find(({ type }) => type === "economyEvent"),
    );
    expect(again.accounts()[1]).toMatchObject({
      balances: { coins: 2_000 - PRICE },
      items: [{ itemId: "back.felt", count: 1 }],
    });
  });

  test("a double tap charges once and is answered twice with a success", async () => {
    const anna = await openWith("tapper", 2_000);
    anna.room.send("buyProduct", felt);
    anna.room.send("buyProduct", felt);
    const answer = await answers(anna, 4);
    expect(typesOf(answer)).toEqual(["account", "account", "economyEvent", "economyEvent"]);
    expect(
      new Set(answer.flatMap((item) => (item.type === "economyEvent" ? item.message.id : []))).size,
    ).toBe(1);
    expect(anna.accounts().at(-1)?.balances.coins).toBe(2_000 - PRICE);
  });

  test("buying an owned item with a new purchase id is refused", async () => {
    const anna = await openWith("again", 2_000);
    anna.room.send("buyProduct", felt);
    await anna.waitForAccount(2);
    anna.room.send("buyProduct", { ...felt, purchaseId: "p2" });
    expect(await answers(anna, 3)).toContainEqual(refusal("buyProduct", "alreadyOwned"));
    expect(anna.accounts().at(-1)?.balances.coins).toBe(2_000 - PRICE);
    expect(log).not.toHaveBeenCalled();
  });

  test("two devices buying the same item at once pay once, and both see it", async () => {
    const devices = [await openWith("pair", 2_000), await open("pair")];
    for (const [index, { room }] of devices.entries()) {
      room.send("buyProduct", { ...felt, purchaseId: `device ${index}` });
    }
    const received: Received[] = [];
    for (const device of devices) {
      received.push(...(await answers(device, 2)));
      expect(device.accounts()[1]).toMatchObject({
        balances: { coins: 2_000 - PRICE },
        items: [{ itemId: "back.felt", count: 1 }],
      });
    }
    expect(typesOf(received)).toEqual(["account", "account", "accountError", "economyEvent"]);
    expect(received).toContainEqual(refusal("buyProduct", "alreadyOwned"));
  });

  test("a purchase id that was used for another product is refused", async () => {
    const anna = await openWith("reuse", 2_000);
    anna.room.send("buyProduct", felt);
    await anna.waitForAccount(2);
    anna.room.send("buyProduct", { ...felt, productId: "table.felt" });
    expect(await answers(anna, 3)).toContainEqual(refusal("buyProduct", "notFound"));
    expect(anna.accounts().at(-1)).toMatchObject({
      balances: { coins: 2_000 - PRICE },
      items: [{ itemId: "back.felt", count: 1 }],
    });
    expect(log).not.toHaveBeenCalled();
  });

  test("equipping is seen on every device, and the default can be equipped again", async () => {
    const [phone, tablet] = [await openWith("dresser", PRICE), await open("dresser")];
    phone.room.send("equip", { slot: "cardBack", itemId: "back.felt" });
    await vi.waitFor(() => expect(phone.received.at(-1)).toEqual(refusal("equip", "notOwned")));
    phone.room.send("buyProduct", felt);
    await phone.waitForAccount(2);
    phone.room.send("equip", { slot: "table", itemId: "back.felt" });
    await vi.waitFor(() => expect(phone.received.at(-1)).toEqual(refusal("equip", "notFound")));
    expect(log).not.toHaveBeenCalled();

    phone.room.send("equip", { slot: "cardBack", itemId: "back.felt" });
    for (const device of [phone, tablet]) {
      const { equipped, balances } = await device.waitForAccount(3);
      expect(equipped).toEqual({ ...DEFAULT_COSMETICS, cardBack: "back.felt" });
      expect(balances.coins).toBe(0);
    }
    tablet.room.send("equip", { slot: "cardBack", itemId: "back.brass" });
    for (const device of [phone, tablet]) {
      expect((await device.waitForAccount(4)).equipped).toEqual(DEFAULT_COSMETICS);
    }
  });

  test.each([
    ["buyProduct", "buyCosmetic", felt],
    ["equip", "equipCosmetic", { slot: "cardBack", itemId: "back.brass" }],
  ] as const)(
    "an unexpected problem with %s is logged and reported",
    async (type, method, payload) => {
      const anna = await open("trouble");
      const broken = vi.spyOn(economy, method).mockRejectedValueOnce(new Error("No database"));
      anna.room.send(type, payload);
      await vi.waitFor(() => expect(anna.received.at(-1)).toEqual(refusal(type, "internal")));
      expect(log).toHaveBeenCalledOnce();
      broken.mockRestore();
    },
  );
});
