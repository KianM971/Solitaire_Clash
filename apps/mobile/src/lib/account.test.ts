import {
  type AccountClientMessages,
  type AccountServerMessages,
  type AccountSnapshot,
  DEFAULT_COSMETICS,
  type EconomyEvent,
} from "@solitaire-clash/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountListener, AccountMessage } from "../net/account/accountConnection.ts";
import { FakeAccountServer } from "../net/account/fakeAccount.ts";
import { type AccountDeps, ANSWER_LIMIT_MS, createAccountStore } from "./account.ts";
import type { SettingsStorage } from "./settings.ts";

const DAY = 24 * 60 * 60_000;
const NOON = 20_000 * DAY + DAY / 2;

beforeEach(() => void vi.useFakeTimers({ now: NOON }));
afterEach(() => void vi.useRealTimers());

function memory(): SettingsStorage {
  const saved = new Map<string, unknown>();
  return { read: (key) => saved.get(key), write: (key, value) => void saved.set(key, value) };
}

function snapshot(change: Partial<AccountSnapshot> = {}): AccountSnapshot {
  return {
    serverTime: Date.now(),
    profile: { playerId: "kim", displayName: "Kim", isGuest: true, canChangeName: false },
    balances: { coins: 600, gems: 0, xp: 0 },
    items: [],
    equipped: DEFAULT_COSMETICS,
    daily: { day: 1, claimable: true, nextClaimAt: Date.now() + DAY / 2, days: [] },
    shop: [
      { productId: "p-felt", itemId: "back.felt", price: { currency: "coins", amount: 500 } },
      { productId: "p-ivory", itemId: "back.ivory", price: { currency: "coins", amount: 500 } },
    ],
    ...change,
  };
}

/** A store on connections that the test answers by hand. */
function byHand(deps: Partial<AccountDeps> = {}) {
  type Sent = { [K in keyof AccountClientMessages]: [K, AccountClientMessages[K]] };
  const connections: {
    listener: AccountListener;
    sent: Sent[keyof AccountClientMessages][];
    open: boolean;
  }[] = [];
  const store = createAccountStore({
    storage: memory(),
    showEquipped: () => {},
    random: () => 1,
    open: (listener) => {
      const connection: (typeof connections)[number] = { listener, sent: [], open: true };
      connections.push(connection);
      return {
        send: (name, payload) =>
          void connection.sent.push([name, payload] as Sent[keyof AccountClientMessages]),
        close: () => {
          connection.open = false;
        },
      };
    },
    ...deps,
  });
  const latest = () => {
    const connection = connections.at(-1);
    if (connection === undefined) throw new Error("Not connected");
    return connection;
  };
  const receive = <K extends keyof AccountServerMessages>(
    name: K,
    payload: AccountServerMessages[K],
  ) => latest().listener.message({ name, payload } as AccountMessage);
  return { store, get: store.state.getState, connections, latest, receive };
}

function connected(deps?: Partial<AccountDeps>) {
  const setup = byHand(deps);
  setup.store.start();
  setup.receive("account", snapshot());
  return setup;
}

function purchaseEvent(purchaseId: string, id = "e1"): EconomyEvent {
  return {
    type: "purchase",
    id,
    createdAt: NOON,
    purchaseId,
    productId: "p-felt",
    changes: [{ currency: "coins", amount: -500 }],
    items: [{ itemId: "back.felt", quantity: 1 }],
    balances: { coins: 100, gems: 0, xp: 0 },
  };
}

const withFelt = () =>
  snapshot({
    balances: { coins: 100, gems: 0, xp: 0 },
    items: [{ itemId: "back.felt", count: 1 }],
  });

describe("connection", () => {
  it("connects once and is connected with the first account", () => {
    const { store, get, connections, receive } = byHand();
    expect(connections).toHaveLength(0);
    store.start();
    store.start();
    expect(connections).toHaveLength(1);
    expect(get()).toMatchObject({ connection: "connecting", account: null });
    receive("account", snapshot());
    expect(get()).toMatchObject({
      connection: "connected",
      account: { balances: { coins: 600 } },
    });
  });

  it("opens a new room after a lost connection, waiting longer each time", () => {
    const { get, connections, latest, receive } = connected();
    for (const wait of [1000, 2000, 4000, 8000, 15_000, 15_000]) {
      const before = connections.length;
      latest().listener.closed();
      expect(get()).toMatchObject({ connection: "offline", account: { balances: { coins: 600 } } });
      vi.advanceTimersByTime(wait - 1);
      expect(connections).toHaveLength(before);
      vi.advanceTimersByTime(1);
      expect(connections).toHaveLength(before + 1);
    }
    receive("account", snapshot());
    latest().listener.closed();
    vi.advanceTimersByTime(1000);
    receive("account", snapshot());
    expect(get().connection).toBe("connected");
  });

  it("gives up on a server that does not answer", () => {
    const { store, connections } = byHand();
    store.start();
    vi.advanceTimersByTime(ANSWER_LIMIT_MS + 1000);
    expect(connections.map(({ open }) => open)).toEqual([false, true]);
  });

  it("ignores what an old connection still says", () => {
    const { get, connections, receive } = connected();
    connections[0]?.listener.closed();
    vi.advanceTimersByTime(1000);
    receive("account", snapshot());
    connections[0]?.listener.message({ name: "account", payload: withFelt() });
    connections[0]?.listener.closed();
    expect(get()).toMatchObject({ connection: "connected", ownedItems: [] });
  });

  it("survives a connection that cannot even be opened", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { store, get } = byHand({
      open: () => {
        throw new Error("not a server URL");
      },
    });
    store.start();
    expect(get().connection).toBe("offline");
    warn.mockRestore();
  });

  it("asks for a fresh account, once at a time, and connects at once if offline", () => {
    const { store, connections, latest, receive } = connected();
    store.refresh();
    store.refresh();
    expect(latest().sent).toEqual([["getAccount", {}]]);
    receive("account", snapshot());
    latest().listener.closed();
    store.refresh();
    expect(connections).toHaveLength(2);
    vi.advanceTimersByTime(5000);
    expect(connections).toHaveLength(2);
  });

  it("asks again when the server's new day has begun", () => {
    const { latest } = connected();
    vi.advanceTimersByTime(DAY / 2);
    expect(latest().sent).toEqual([]);
    vi.advanceTimersByTime(3000);
    expect(latest().sent).toEqual([["getAccount", {}]]);
  });

  it("tells the server's time on a phone with a wrong clock", () => {
    const { store, receive } = connected();
    receive("account", snapshot({ serverTime: NOON - 3 * DAY }));
    vi.advanceTimersByTime(5000);
    expect(store.serverNow()).toBe(NOON - 3 * DAY + 5000);
  });
});

describe("buying", () => {
  it("sends one purchase for a double tap, and is done when the item is there", () => {
    const { store, get, latest, receive } = connected();
    store.buy("p-felt");
    store.buy("p-felt");
    store.buy("p-ivory");
    expect(latest().sent).toHaveLength(1);
    const [, request] = latest().sent[0] ?? [];
    const { purchaseId } = request as AccountClientMessages["buyProduct"];
    receive("economyEvent", purchaseEvent(purchaseId));
    expect(get().purchase?.status).toBe("sending");
    // Not from the event: only `account` changes the balance.
    expect(get().account?.balances.coins).toBe(600);
    receive("account", withFelt());
    expect(get()).toMatchObject({
      purchase: { status: "done" },
      ownedItems: ["back.felt"],
      account: { balances: { coins: 100 } },
    });
    store.buy("p-felt");
    expect(latest().sent).toHaveLength(1);
  });

  it("repeats the same purchase after a reconnect, also if the first one went through", () => {
    const { store, get, connections, latest, receive } = connected();
    store.buy("p-felt");
    const first = latest().sent[0];
    latest().listener.closed();
    expect(get().purchase?.status).toBe("sending");
    vi.advanceTimersByTime(1000);
    receive("account", withFelt());
    expect(connections).toHaveLength(2);
    expect(latest().sent).toEqual([first]);
    receive("account", withFelt());
    expect(latest().sent).toHaveLength(1);
    const [, request] = first ?? [];
    const { purchaseId } = request as AccountClientMessages["buyProduct"];
    receive("economyEvent", purchaseEvent(purchaseId));
    expect(get().purchase).toMatchObject({ status: "done", failure: null });
  });

  it("takes a silent connection for dead and repeats the purchase on a new one", () => {
    const { store, connections, latest, receive } = connected();
    store.buy("p-felt");
    vi.advanceTimersByTime(ANSWER_LIMIT_MS + 1000);
    receive("account", snapshot());
    expect(connections[0]?.open).toBe(false);
    expect(latest().sent).toEqual(connections[0]?.sent);
  });

  it("reuses the id only while the result is unknown", () => {
    const { store, get, latest, receive } = connected();
    const buyAndFail = (reason: "internal" | "insufficientFunds") => {
      store.buy("p-felt");
      const [, request] = latest().sent.findLast(([name]) => name === "buyProduct") ?? [];
      receive("accountError", { request: "buyProduct", reason });
      expect(get().purchase).toMatchObject({ status: "failed", failure: reason });
      return (request as AccountClientMessages["buyProduct"]).purchaseId;
    };
    const unknown = buyAndFail("internal");
    expect(buyAndFail("insufficientFunds")).toBe(unknown);
    expect(latest().sent.at(-1)).toEqual(["getAccount", {}]);
    vi.advanceTimersByTime(1);
    expect(buyAndFail("internal")).not.toBe(unknown);
  });

  it("does nothing offline or for an unknown product", () => {
    const { store, get, latest } = connected();
    store.buy("p-unknown");
    latest().listener.closed();
    store.buy("p-felt");
    store.equip("table", "table.black");
    store.claimDaily();
    expect(get()).toMatchObject({ purchase: null, equipping: null, claiming: null });
    expect(latest().sent).toEqual([]);
  });
});

describe("events", () => {
  it("passes each one on once, also after a reconnect", () => {
    const { store, latest, receive } = connected();
    const events: unknown[] = [];
    store.state.subscribe(({ lastEvent }, before) => {
      if (lastEvent !== before.lastEvent) events.push(lastEvent?.id);
    });
    receive("economyEvent", purchaseEvent("other"));
    receive("economyEvent", purchaseEvent("other", "e2"));
    latest().listener.closed();
    vi.advanceTimersByTime(1000);
    receive("account", snapshot());
    receive("economyEvent", purchaseEvent("other"));
    expect(events).toEqual(["e1", "e2"]);
  });
});

describe("equipping", () => {
  const FELT = { ...DEFAULT_COSMETICS, cardBack: "back.felt" };

  it("changes the look only when the server confirms it", () => {
    const showEquipped = vi.fn();
    const { store, get, latest, receive } = connected({ showEquipped });
    showEquipped.mockClear();
    store.equip("cardBack", "back.felt");
    store.equip("cardBack", "back.felt");
    expect(latest().sent).toEqual([["equip", { slot: "cardBack", itemId: "back.felt" }]]);
    // An account from before the request does not count as its answer.
    receive("account", snapshot());
    expect(get().equipping).not.toBeNull();
    receive("account", snapshot({ equipped: FELT }));
    expect(get().equipping).toBeNull();
    expect(showEquipped).toHaveBeenLastCalledWith(FELT);
  });

  it("says when it failed, and forgets that once it turns out to have worked", () => {
    const { store, get, latest, receive } = connected();
    store.equip("cardBack", "back.felt");
    receive("accountError", { request: "equip", reason: "notOwned" });
    expect(get().equipping?.failure).toBe("notOwned");
    receive("account", snapshot());
    store.dismissResults();
    expect(get().equipping).toBeNull();

    store.equip("cardBack", "back.felt");
    latest().listener.closed();
    expect(get().equipping?.failure).toBe("noAnswer");
    vi.advanceTimersByTime(1000);
    receive("account", snapshot({ equipped: FELT }));
    expect(get().equipping).toBeNull();
  });
});

describe("daily reward", () => {
  it("claims once for a double tap", () => {
    const { store, get, latest, receive } = connected();
    store.claimDaily();
    store.claimDaily();
    expect(latest().sent).toEqual([["claimDaily", {}]]);
    expect(get().claiming).toEqual({ failure: null });
    const claimed = { day: 2, claimable: false, nextClaimAt: NOON + DAY / 2, days: [] };
    receive("account", snapshot({ daily: claimed }));
    expect(get().claiming).toBeNull();
    store.claimDaily();
    expect(latest().sent).toHaveLength(1);
  });

  it("can be tapped again if the claim was lost with the connection", () => {
    const { store, get, latest, receive } = connected();
    store.claimDaily();
    latest().listener.closed();
    expect(get().claiming).toEqual({ failure: "noAnswer" });
    vi.advanceTimersByTime(1000);
    receive("account", snapshot());
    expect(latest().sent).toEqual([]);
    store.claimDaily();
    expect(latest().sent).toEqual([["claimDaily", {}]]);
  });
});

describe("on the phone", () => {
  it("remembers what is owned for an offline start, and forgets it for another player", () => {
    const storage = memory();
    const showEquipped = vi.fn();
    const { store, get, connections, receive } = connected({ storage, showEquipped });
    receive("account", withFelt());
    expect(byHand({ storage }).get().ownedItems).toEqual(["back.felt"]);

    store.buy("p-ivory");
    store.switchPlayer();
    expect(connections.map(({ open }) => open)).toEqual([false, true]);
    expect(get()).toMatchObject({
      connection: "connecting",
      account: null,
      ownedItems: [],
      purchase: null,
    });
    expect(showEquipped).toHaveBeenLastCalledWith(DEFAULT_COSMETICS);
    expect(byHand({ storage }).get().ownedItems).toEqual([]);
    receive("account", snapshot());
    expect(connections[1]?.sent).toEqual([]);
  });

  it("does not trust the storage", () => {
    for (const saved of ["{", '{"a":1}', 5, undefined]) {
      const { get } = byHand({ storage: { read: () => saved, write: () => {} } });
      expect(get().ownedItems).toEqual([]);
    }
  });
});

describe("with the fake server", () => {
  function withFake() {
    const server = new FakeAccountServer({ latencyMs: 100, startCoins: 1200 });
    const store = createAccountStore({
      open: (listener) => server.open("Kim", listener),
      storage: memory(),
      showEquipped: () => {},
    });
    store.start();
    vi.advanceTimersByTime(200);
    return { server, store, get: store.state.getState };
  }

  it("claims, buys and equips", () => {
    const { store, get } = withFake();
    store.claimDaily();
    store.buy("back.felt");
    vi.advanceTimersByTime(200);
    store.equip("cardBack", "back.felt");
    vi.advanceTimersByTime(200);
    expect(get()).toMatchObject({
      account: { balances: { coins: 725 }, equipped: { cardBack: "back.felt" } },
      purchase: { status: "done" },
      equipping: null,
      claiming: null,
    });
  });

  it("pays once when the answer to a purchase is lost", () => {
    const { server, store, get } = withFake();
    server.loseNextAnswer();
    store.buy("back.felt");
    vi.advanceTimersByTime(3000);
    expect(get()).toMatchObject({
      connection: "connected",
      account: { balances: { coins: 700 } },
      purchase: { status: "done", failure: null },
    });
  });

  it("finishes a purchase that never arrived, once it is online again", () => {
    const { server, store, get } = withFake();
    store.buy("back.felt");
    server.goOffline(5000);
    vi.advanceTimersByTime(4000);
    expect(get()).toMatchObject({ connection: "offline", purchase: { status: "sending" } });
    vi.advanceTimersByTime(30_000);
    expect(get()).toMatchObject({
      account: { balances: { coins: 700 } },
      purchase: { status: "done" },
    });
  });
});
