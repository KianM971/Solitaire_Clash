import type { BalanceChange, ItemChange } from "@solitaire-clash/shared";
import {
  createEconomy,
  createLedger,
  createMemoryStore,
  type EconomyConfigInput,
  type EconomyStore,
  type EconomyTransaction,
  type EntryDraft,
  FRIEND_INVITE_REWARD,
  type Ledger,
  LOGIN_REWARD_IDS,
  parseEconomyConfig,
} from "./index.ts";

/** Fake numbers for tests. They are NOT balancing values, do not copy them into a real config. */
export const FAKE_CONFIG: EconomyConfigInput = {
  rewards: {
    matchPlayed: { fakeWin: { coins: 11, xp: 7 }, fakeLoss: { xp: 3 } },
    quest: { fakeQuest: { coins: 13, items: { fakeFreeze: 2 } } },
    streak: {
      fakeStreak: { coins: 17 },
      ...Object.fromEntries(LOGIN_REWARD_IDS.map((id, index) => [id, { coins: 53 + index }])),
    },
    levelUp: { fakeLevel: { gems: 19 } },
    rankUp: { fakeRank: { coins: 23, gems: 29 } },
    season: { fakeSeason: { items: { fakeCardBack: 1 } } },
    battlePass: { fakeTier: { coins: 31 } },
    chest: { fakeChest: { coins: 37 } },
  },
  friendInvite: FRIEND_INVITE_REWARD,
  products: {
    fakeFreezePack: { price: { coins: 41 }, items: { fakeFreeze: 3 } },
    fakeGemPack: { price: { gems: 43 }, items: { fakeFreeze: 5, fakeShield: 1 } },
  },
  tables: {
    fakeSmall: { entryFee: 47, houseCut: 9 },
    fakeLarge: { entryFee: 470, houseCut: 0 },
  },
};

let createStore = createMemoryStore;

/** Runs the tests of this folder against another store. See `storage/economy-tests.ts`. */
export function useTestStore(create: () => EconomyStore): void {
  createStore = create;
}

/** An empty store of the kind that is being tested. */
export function createTestStore(): EconomyStore {
  return createStore();
}

export function createTestEconomy(store: EconomyStore = createTestStore()) {
  let nextId = 1;
  const clock = { time: 1_000 };
  const ledger = createLedger({
    store,
    now: () => clock.time,
    newId: () => `entry-${nextId++}`,
  });
  /** The same accounts with another config, as after a deploy with new balancing values. */
  const withConfig = (config: EconomyConfigInput) =>
    createEconomy(parseEconomyConfig(config), ledger);
  return { economy: withConfig(FAKE_CONFIG), ledger, clock, withConfig };
}

/** An entry with any content, to test the ledger itself and to fill accounts. Paying is a purchase. */
export function draft(
  playerId: string,
  idempotencyKey: string,
  changes: readonly BalanceChange[],
  items: readonly ItemChange[] = [],
): EntryDraft {
  const event: EntryDraft["event"] = changes.some(({ amount }) => amount < 0)
    ? { type: "purchase", purchaseId: idempotencyKey, productId: "fake", changes, items }
    : { type: "rewardGranted", reason: "quest", matchId: null, changes, items };
  return { playerId, idempotencyKey, rewardId: null, event };
}

export async function giveCoins(ledger: Ledger, playerId: string, amount: number): Promise<void> {
  await ledger.apply(draft(playerId, "give", [{ currency: "coins", amount }]));
}

/**
 * Behaves like a busy database: other code runs between the steps of a transaction, and when
 * `shouldRetry` says so, a finished transaction is undone and run again.
 */
export function createBusyStore(
  shouldRetry: () => boolean,
  inner: EconomyStore = createTestStore(),
): EconomyStore {
  const lostRace = new Error("Lost against a simultaneous transaction");
  return {
    async transaction<T>(work: (tx: EconomyTransaction) => Promise<T>): Promise<T> {
      while (true) {
        try {
          return await inner.transaction(async (tx) => {
            const result = await work(pausing(tx));
            if (shouldRetry()) throw lostRace;
            return result;
          });
        } catch (error) {
          if (error !== lostRace) throw error;
        }
      }
    },
  };
}

function pausing(tx: EconomyTransaction): EconomyTransaction {
  const pause = () => new Promise<void>((resolve) => setImmediate(resolve));
  return {
    getAccount: (playerId) => pause().then(() => tx.getAccount(playerId)),
    findEntry: (playerId, key) => pause().then(() => tx.findEntry(playerId, key)),
    listEntries: (playerId) => pause().then(() => tx.listEntries(playerId)),
    appendEntry: (entry) => pause().then(() => tx.appendEntry(entry)),
    getEquipped: (playerId) => pause().then(() => tx.getEquipped(playerId)),
    setEquipped: (playerId, slot, itemId) =>
      pause().then(() => tx.setEquipped(playerId, slot, itemId)),
    findTableMatch: (matchId) => pause().then(() => tx.findTableMatch(matchId)),
    saveTableMatch: (match) => pause().then(() => tx.saveTableMatch(match)),
  };
}
