/**
 * The account room without a server, for development and tests. It follows the rules of the shared
 * contract (packages/shared/src/account.ts). Accounts last until the app closes.
 */
import {
  type AccountClientMessages,
  type AccountServerMessages,
  type AccountSnapshot,
  type BalanceChange,
  type Balances,
  COSMETICS,
  type CosmeticSlot,
  type Currency,
  DEFAULT_COSMETICS,
  type EconomyEvent,
  findCosmetic,
  type PurchaseEvent,
  type ShopProduct,
} from "@solitaire-clash/shared";
import type {
  AccountConnection,
  AccountDevHooks,
  AccountListener,
  AccountMessage,
} from "./accountConnection.ts";
import { FAKE_ACCOUNT } from "./fakeAccountConfig.ts";

const DAY_MS = 24 * 60 * 60_000;

type Reason = AccountServerMessages["accountError"]["reason"];

interface Player {
  balances: Balances;
  readonly items: Set<string>;
  equipped: Readonly<Record<CosmeticSlot, string>>;
  readonly purchases: Map<string, PurchaseEvent>;
  /** The last daily reward: which UTC day, counted from 1970, and which of the 7. */
  claimed: { readonly date: number; readonly day: number } | null;
}

interface Client {
  readonly playerId: string;
  readonly listener: AccountListener;
  /** The answer to a request that is still on its way counts for nothing once this is false. */
  open: boolean;
  /** When the last message arrives. The next one cannot overtake it, as on a real connection. */
  busyUntil: number;
}

export interface FakeAccountOptions {
  readonly latencyMs?: number;
  readonly startCoins?: number;
  /** The server's clock. */
  readonly now?: () => number;
}

/** More dev controls, for the daily reward. */
export interface DailyDevHooks extends AccountDevHooks {
  /** Moves the server's clock ahead. Two days are a missed day. */
  skipDays(days: number): void;
  /** Moves the server's clock to this long before the next day. */
  skipToNextDay(msBefore: number): void;
  /** Makes this day of the cycle the one that can be claimed. */
  setDailyDay(day: number): void;
}

export class FakeAccountServer implements DailyDevHooks {
  private readonly clock: () => number;
  private clockShiftMs = 0;
  private readonly startCoins: number;
  private latencyMs: number;
  private readonly players = new Map<string, Player>();
  private readonly clients = new Set<Client>();
  private events = 0;
  private offline = false;
  private onlineTimer: ReturnType<typeof setTimeout> | undefined;
  private failing = false;
  private losing = false;

  constructor(options: FakeAccountOptions = {}) {
    this.clock = options.now ?? Date.now;
    this.startCoins = options.startCoins ?? FAKE_ACCOUNT.startCoins;
    this.latencyMs = options.latencyMs ?? FAKE_ACCOUNT.latencyMs;
  }

  open(playerId: string, listener: AccountListener): AccountConnection {
    const client: Client = { playerId, listener, open: true, busyUntil: 0 };
    let joined = false;
    setTimeout(() => {
      if (!client.open) return;
      if (this.offline) {
        client.open = false;
        listener.closed();
        return;
      }
      joined = true;
      this.clients.add(client);
      this.sendAccount(client);
    }, this.latencyMs / 2);
    return {
      send: (name, payload) => {
        // A copy, as if it had gone through a real connection.
        const sent = structuredClone(payload);
        if (joined) this.later(client, () => this.answer(client, name, sent));
      },
      close: () => {
        client.open = false;
        this.clients.delete(client);
      },
    };
  }

  goOffline(durationMs: number): void {
    clearTimeout(this.onlineTimer);
    this.offline = true;
    this.onlineTimer = setTimeout(() => {
      this.offline = false;
    }, durationMs);
    for (const client of [...this.clients]) this.drop(client);
  }

  setLatency(latencyMs: number): void {
    this.latencyMs = latencyMs;
  }

  loseNextAnswer(): void {
    this.losing = true;
  }

  failNext(): void {
    this.failing = true;
  }

  setCoins(coins: number): void {
    for (const playerId of new Set([...this.clients].map((client) => client.playerId))) {
      const player = this.player(playerId);
      player.balances = { ...player.balances, coins };
      this.changed(playerId);
    }
  }

  skipDays(days: number): void {
    this.clockShiftMs += days * DAY_MS;
    for (const client of this.clients) this.sendAccount(client);
  }

  skipToNextDay(msBefore: number): void {
    this.clockShiftMs += (this.today() + 1) * DAY_MS - msBefore - this.now();
    for (const client of this.clients) this.sendAccount(client);
  }

  setDailyDay(day: number): void {
    for (const { playerId } of this.clients) {
      this.player(playerId).claimed = day === 1 ? null : { date: this.today() - 1, day: day - 1 };
      this.changed(playerId);
    }
  }

  private now(): number {
    return this.clock() + this.clockShiftMs;
  }

  private answer(client: Client, name: keyof AccountClientMessages, payload: unknown): void {
    if (this.failing) {
      this.failing = false;
      this.refuse(client, name, "internal");
      return;
    }
    if (this.losing) {
      this.losing = false;
      this.handle(client, name, payload);
      this.drop(client);
      return;
    }
    this.handle(client, name, payload);
  }

  private handle(client: Client, name: keyof AccountClientMessages, payload: unknown): void {
    if (name === "getAccount") this.sendAccount(client);
    if (name === "claimDaily") this.claimDaily(client);
    if (name === "buyProduct") this.buy(client, payload as AccountClientMessages["buyProduct"]);
    if (name === "equip") this.equip(client, payload as AccountClientMessages["equip"]);
  }

  private claimDaily(client: Client): void {
    const player = this.player(client.playerId);
    const { day, claimable } = this.dailyOf(player);
    if (!claimable) {
      this.refuse(client, "claimDaily", "notClaimable");
      return;
    }
    player.claimed = { date: this.today(), day };
    const event: EconomyEvent = {
      ...this.apply(player, DAILY_REWARDS[day - 1] ?? [], []),
      type: "rewardGranted",
      reason: "streak",
      matchId: null,
    };
    this.send(client, { name: "economyEvent", payload: event });
    this.changed(client.playerId);
  }

  private buy(client: Client, request: AccountClientMessages["buyProduct"]): void {
    const { purchaseId, productId } = request;
    const player = this.player(client.playerId);
    const earlier = player.purchases.get(purchaseId);
    if (earlier !== undefined) {
      if (earlier.productId !== productId) {
        this.refuse(client, "buyProduct", "notFound");
        return;
      }
      this.send(client, { name: "economyEvent", payload: earlier });
      this.sendAccount(client);
      return;
    }
    const product = SHOP.find((candidate) => candidate.productId === productId);
    if (product === undefined) {
      this.refuse(client, "buyProduct", "notFound");
      return;
    }
    const { itemId, price } = product;
    if (player.items.has(itemId)) {
      this.refuse(client, "buyProduct", "alreadyOwned");
      return;
    }
    if (player.balances[price.currency] < price.amount) {
      this.refuse(client, "buyProduct", "insufficientFunds");
      return;
    }
    const paid = [{ currency: price.currency, amount: -price.amount }];
    const event: PurchaseEvent = {
      ...this.apply(player, paid, [{ itemId, quantity: 1 }]),
      type: "purchase",
      purchaseId,
      productId,
    };
    player.items.add(itemId);
    player.purchases.set(purchaseId, event);
    this.send(client, { name: "economyEvent", payload: event });
    this.changed(client.playerId);
  }

  private equip(client: Client, { slot, itemId }: AccountClientMessages["equip"]): void {
    const player = this.player(client.playerId);
    const cosmetic = findCosmetic(itemId);
    if (cosmetic?.slot !== slot) {
      this.refuse(client, "equip", "notFound");
      return;
    }
    if (!cosmetic.isDefault && !player.items.has(itemId)) {
      this.refuse(client, "equip", "notOwned");
      return;
    }
    player.equipped = { ...player.equipped, [slot]: itemId };
    this.changed(client.playerId);
  }

  private apply(player: Player, changes: readonly BalanceChange[], items: EconomyEvent["items"]) {
    const balances = { ...player.balances };
    for (const { currency, amount } of changes) balances[currency] += amount;
    player.balances = balances;
    this.events++;
    return { id: `fake-${this.events}`, createdAt: this.now(), changes, items, balances };
  }

  private player(playerId: string): Player {
    const known = this.players.get(playerId);
    if (known !== undefined) return known;
    const player: Player = {
      balances: { coins: this.startCoins, gems: 0, xp: 0 },
      items: new Set(),
      equipped: DEFAULT_COSMETICS,
      purchases: new Map(),
      claimed: null,
    };
    this.players.set(playerId, player);
    return player;
  }

  private snapshot(playerId: string): AccountSnapshot {
    const player = this.player(playerId);
    return {
      serverTime: this.now(),
      // The fake server cannot change names yet.
      profile: { playerId, displayName: playerId, isGuest: true, canChangeName: false },
      balances: player.balances,
      items: [...player.items].map((itemId) => ({ itemId, count: 1 })),
      equipped: player.equipped,
      daily: {
        ...this.dailyOf(player),
        nextClaimAt: (this.today() + 1) * DAY_MS,
        days: DAILY_REWARDS,
      },
      shop: SHOP,
    };
  }

  private dailyOf({ claimed }: Player): { readonly day: number; readonly claimable: boolean } {
    if (claimed === null) return { day: 1, claimable: true };
    const next = (claimed.day % DAILY_REWARDS.length) + 1;
    const missed = this.today() - claimed.date > 1;
    return { day: missed ? 1 : next, claimable: claimed.date !== this.today() };
  }

  private today(): number {
    return Math.floor(this.now() / DAY_MS);
  }

  /** After every change, everyone with this account hears about it. */
  private changed(playerId: string): void {
    for (const client of this.clients) if (client.playerId === playerId) this.sendAccount(client);
  }

  private sendAccount(client: Client): void {
    this.send(client, { name: "account", payload: this.snapshot(client.playerId) });
  }

  private refuse(client: Client, request: keyof AccountClientMessages, reason: Reason): void {
    this.send(client, { name: "accountError", payload: { request, reason } });
  }

  private send(client: Client, message: AccountMessage): void {
    const sent = structuredClone(message);
    this.later(client, () => client.listener.message(sent));
  }

  /** Half the latency each way. Whatever is on its way when the connection is lost never arrives. */
  private later(client: Client, run: () => void): void {
    client.busyUntil = Math.max(client.busyUntil, Date.now() + this.latencyMs / 2);
    setTimeout(() => {
      if (client.open) run();
    }, client.busyUntil - Date.now());
  }

  private drop(client: Client): void {
    if (!client.open) return;
    client.open = false;
    this.clients.delete(client);
    client.listener.closed();
  }
}

const SHOP: readonly ShopProduct[] = COSMETICS.filter(({ isDefault }) => !isDefault).map(
  ({ itemId }) => ({
    productId: itemId,
    itemId,
    price: { currency: "coins", amount: FAKE_ACCOUNT.cosmeticPrice },
  }),
);

const DAILY_REWARDS: readonly (readonly BalanceChange[])[] = FAKE_ACCOUNT.dailyRewards.map(
  (reward) =>
    Object.entries(reward).map(([currency, amount]) => ({
      currency: currency as Currency,
      amount,
    })),
);
