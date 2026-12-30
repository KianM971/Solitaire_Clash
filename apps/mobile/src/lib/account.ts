/**
 * The player's account: coins, items, the shop and the daily reward. One store for the whole app.
 * It shows what the server sent and never works out a balance itself. It opens a new connection
 * whenever one is lost, so nothing here gets in the way of playing offline.
 *
 * Pure, like settings.ts: the connection and the storage are passed in (see accountHooks.ts).
 */
import {
  type AccountServerMessages,
  type AccountSnapshot,
  type CosmeticSlot,
  DEFAULT_COSMETICS,
  type EconomyEvent,
} from "@solitaire-clash/shared";
import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  AccountConnection,
  AccountMessage,
  OpenAccount,
} from "../net/account/accountConnection.ts";
import type { Equipped } from "./cosmetics.ts";
import type { SettingsStorage } from "./settings.ts";

/** A connection that owes an answer for this long is taken for dead. */
export const ANSWER_LIMIT_MS = 10_000;
const FIRST_RETRY_MS = 1000;
const LONGEST_RETRY_MS = 15_000;
/** Longer timers do not work in JavaScript. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

const OWNED_KEY = "solitaireclash.ownedItems";

/** `noAnswer`: the connection was lost, so the request may or may not have worked. */
export type Failure = AccountServerMessages["accountError"]["reason"] | "noAnswer";

export interface Purchase {
  readonly productId: string;
  readonly itemId: string;
  /** Still `sending` while the connection is lost: it is sent again after that. */
  readonly status: "sending" | "done" | "failed";
  readonly failure: Failure | null;
}

export interface Equipping {
  readonly slot: CosmeticSlot;
  readonly itemId: string;
  /** Null while the server has not answered. Until then the old item stays equipped. */
  readonly failure: Failure | null;
}

export interface AccountState {
  /** `connecting` only for the first time. After that it is one of the other two. */
  readonly connection: "connecting" | "connected" | "offline";
  /** The last one the server sent, also while offline. Null until the first one. */
  readonly account: AccountSnapshot | null;
  /** Remembered on the phone, so it is there before `account` and offline. No defaults. */
  readonly ownedItems: readonly string[];
  /** Server time minus the phone's time. */
  readonly clockOffsetMs: number;
  /** The last reward or purchase. Each one gets here once. */
  readonly lastEvent: EconomyEvent | null;
  readonly purchase: Purchase | null;
  readonly equipping: Equipping | null;
  /** The daily reward was tapped. `failure` is null while the server has not answered. */
  readonly claiming: { readonly failure: Failure | null } | null;
}

export interface AccountDeps {
  readonly open: OpenAccount;
  readonly storage: SettingsStorage;
  /** Called with what the server says is equipped. */
  readonly showEquipped: (equipped: Equipped) => void;
  /** Between 0 and 1. Replace in tests. */
  readonly random?: () => number;
}

export interface AccountStore {
  readonly state: StoreApi<AccountState>;
  /** Connects, and stays connected from then on. Calling it again does nothing. */
  start(): void;
  /** Asks for a fresh account. While offline it tries to connect now instead of later. */
  refresh(): void;
  /** The guest name changed: forgets everything and connects as the new player. */
  switchPlayer(): void;
  claimDaily(): void;
  /** Does nothing while another purchase runs, or if the item is already there. */
  buy(productId: string): void;
  /** Forgets how the last requests went, once the player has seen it. Running ones go on. */
  dismissResults(): void;
  equip(slot: CosmeticSlot, itemId: string): void;
  /** What the server's clock says now, in ms. */
  serverNow(): number;
}

type Timer = ReturnType<typeof setTimeout>;

const NOTHING_YET = {
  connection: "connecting",
  account: null,
  clockOffsetMs: 0,
  lastEvent: null,
  purchase: null,
  equipping: null,
  claiming: null,
} as const;

export function createAccountStore({
  open,
  storage,
  showEquipped,
  random = Math.random,
}: AccountDeps): AccountStore {
  const state = createStore<AccountState>(() => ({
    ...NOTHING_YET,
    ownedItems: readOwned(storage),
  }));
  const { getState: get, setState: set } = state;

  let started = false;
  let connection: AccountConnection | null = null;
  let awaitingAccount = false;
  let failedAttempts = 0;
  let answerTimer: Timer | undefined;
  let retryTimer: Timer | undefined;
  let newDayTimer: Timer | undefined;
  const handledEvents = new Set<string>();
  /** By product: the id of each purchase that may have gone through without us knowing. */
  const purchaseIds = new Map<string, string>();
  /** The server confirmed the running purchase. It is done once the item is there as well. */
  let paid = false;

  function connect(): void {
    clearTimeout(retryTimer);
    awaitingAccount = true;
    try {
      const opened = open({
        message: (message) => {
          if (connection === opened) receive(message);
        },
        closed: () => {
          if (connection === opened) lose();
        },
      });
      connection = opened;
    } catch (error) {
      // For example a server address with a typo.
      console.warn("[account] could not connect", error);
      lose();
      return;
    }
    watchForAnswer();
  }

  function lose(): void {
    connection?.close();
    connection = null;
    awaitingAccount = false;
    clearTimeout(answerTimer);
    clearTimeout(newDayTimer);
    const { equipping, claiming } = get();
    set({
      connection: "offline",
      // Not sent again: the next account shows whether they worked.
      equipping: isWaiting(equipping) ? { ...equipping, failure: "noAnswer" } : null,
      claiming: isWaiting(claiming) ? { failure: "noAnswer" } : null,
    });
    const delay = Math.min(LONGEST_RETRY_MS, FIRST_RETRY_MS * 2 ** failedAttempts);
    failedAttempts++;
    // Spread out, so that not everyone comes back at once after a server restart.
    retryTimer = setTimeout(connect, delay * (0.5 + random() / 2));
  }

  /** Call after sending or receiving anything. */
  function watchForAnswer(): void {
    clearTimeout(answerTimer);
    const { purchase, equipping, claiming } = get();
    const waiting =
      awaitingAccount ||
      purchase?.status === "sending" ||
      isWaiting(equipping) ||
      isWaiting(claiming);
    if (waiting) answerTimer = setTimeout(lose, ANSWER_LIMIT_MS);
  }

  function receive(message: AccountMessage): void {
    switch (message.name) {
      case "account":
        receiveAccount(message.payload);
        break;
      case "economyEvent":
        receiveEvent(message.payload);
        break;
      case "accountError":
        receiveError(message.payload);
        break;
    }
    if (connection !== null) watchForAnswer();
  }

  function receiveAccount(account: AccountSnapshot): void {
    const isFirst = get().connection !== "connected";
    failedAttempts = 0;
    awaitingAccount = false;
    const ownedItems = account.items.filter(({ count }) => count > 0).map(({ itemId }) => itemId);
    const { equipping, claiming } = get();
    set({
      connection: "connected",
      account,
      ownedItems,
      clockOffsetMs: account.serverTime - Date.now(),
      equipping:
        equipping !== null && account.equipped[equipping.slot] === equipping.itemId
          ? null
          : equipping,
      claiming: account.daily.claimable ? claiming : null,
    });
    writeOwned(storage, ownedItems);
    showEquipped(account.equipped);
    finishPurchase();
    // The answer may have been lost with the old connection. The same id is never charged twice.
    if (isFirst) sendPurchase();

    clearTimeout(newDayTimer);
    // A little late, so that the new day has begun for sure, and not everyone asks at once.
    const newDayIn = account.daily.nextClaimAt - account.serverTime + 1000 + random() * 2000;
    newDayTimer = setTimeout(refresh, Math.min(LONGEST_TIMER_MS, newDayIn));
  }

  function receiveEvent(event: EconomyEvent): void {
    // `event.balances` is not shown: a repeated event has old ones, and `account` always follows.
    if (event.type === "purchase" && event.purchaseId === purchaseIds.get(event.productId)) {
      paid = true;
      finishPurchase();
    }
    if (handledEvents.has(event.id)) return;
    handledEvents.add(event.id);
    set({ lastEvent: event });
  }

  function receiveError({ request, reason }: AccountServerMessages["accountError"]): void {
    const { purchase, equipping, claiming } = get();
    switch (request) {
      case "getAccount":
        // Without a first account there is nothing to show, so start over.
        if (get().connection !== "connected") lose();
        awaitingAccount = false;
        return;
      case "claimDaily":
        if (claiming !== null) set({ claiming: { failure: reason } });
        break;
      case "equip":
        if (equipping !== null) set({ equipping: { ...equipping, failure: reason } });
        break;
      case "buyProduct":
        if (purchase?.status !== "sending") return;
        // After any other error this purchase is over, and buying again is a new one.
        if (reason !== "internal") purchaseIds.delete(purchase.productId);
        set({ purchase: { ...purchase, status: "failed", failure: reason } });
        break;
    }
    // What the player saw was out of date, or else the server would not have refused.
    if (reason !== "internal") refresh();
  }

  function finishPurchase(): void {
    const { purchase, ownedItems } = get();
    if (!paid || purchase?.status !== "sending" || !ownedItems.includes(purchase.itemId)) return;
    paid = false;
    purchaseIds.delete(purchase.productId);
    set({ purchase: { ...purchase, status: "done" } });
  }

  function sendPurchase(): void {
    const { purchase } = get();
    if (purchase?.status !== "sending") return;
    const { productId } = purchase;
    const purchaseId = purchaseIds.get(productId) ?? newId(random);
    purchaseIds.set(productId, purchaseId);
    connection?.send("buyProduct", { purchaseId, productId });
    watchForAnswer();
  }

  function refresh(): void {
    if (!started) return;
    if (connection === null) {
      failedAttempts = 0;
      connect();
    } else if (!awaitingAccount) {
      awaitingAccount = true;
      connection.send("getAccount", {});
      watchForAnswer();
    }
  }

  return {
    state,
    start() {
      if (started) return;
      started = true;
      connect();
    },
    refresh,
    switchPlayer() {
      connection?.close();
      connection = null;
      clearTimeout(answerTimer);
      clearTimeout(retryTimer);
      clearTimeout(newDayTimer);
      failedAttempts = 0;
      handledEvents.clear();
      purchaseIds.clear();
      paid = false;
      set({ ...NOTHING_YET, ownedItems: [] });
      writeOwned(storage, []);
      showEquipped(DEFAULT_COSMETICS);
      if (started) connect();
    },
    claimDaily() {
      const { account, claiming, connection: status } = get();
      if (status !== "connected" || !account?.daily.claimable || isWaiting(claiming)) return;
      set({ claiming: { failure: null } });
      connection?.send("claimDaily", {});
      watchForAnswer();
    },
    buy(productId) {
      const { account, ownedItems, purchase, connection: status } = get();
      const product = account?.shop.find((candidate) => candidate.productId === productId);
      if (status !== "connected" || product === undefined) return;
      if (purchase?.status === "sending" || ownedItems.includes(product.itemId)) return;
      paid = false;
      const { itemId } = product;
      set({ purchase: { productId, itemId, status: "sending", failure: null } });
      sendPurchase();
    },
    dismissResults() {
      const { purchase, equipping, claiming } = get();
      set({
        purchase: purchase?.status === "sending" ? purchase : null,
        equipping: isWaiting(equipping) ? equipping : null,
        claiming: isWaiting(claiming) ? claiming : null,
      });
    },
    equip(slot, itemId) {
      const { account, equipping, connection: status } = get();
      if (status !== "connected" || isWaiting(equipping)) return;
      if (account?.equipped[slot] === itemId) {
        set({ equipping: null });
        return;
      }
      set({ equipping: { slot, itemId, failure: null } });
      connection?.send("equip", { slot, itemId });
      watchForAnswer();
    },
    serverNow: () => Date.now() + get().clockOffsetMs,
  };
}

function isWaiting<T extends { readonly failure: Failure | null }>(
  request: T | null,
): request is T {
  return request !== null && request.failure === null;
}

/** Unique enough for one player's purchases. React Native has no `crypto.randomUUID`. */
function newId(random: () => number): string {
  const part = () => Math.floor(random() * 36 ** 8).toString(36);
  return `${Date.now().toString(36)}-${part()}-${part()}`;
}

function readOwned(storage: SettingsStorage): readonly string[] {
  try {
    const saved: unknown = JSON.parse(String(storage.read(OWNED_KEY)));
    return Array.isArray(saved) ? saved.filter((itemId) => typeof itemId === "string") : [];
  } catch {
    return [];
  }
}

function writeOwned(storage: SettingsStorage, itemIds: readonly string[]): void {
  try {
    storage.write(OWNED_KEY, JSON.stringify(itemIds));
  } catch {
    // Not saved, but it still counts until the app closes.
  }
}
