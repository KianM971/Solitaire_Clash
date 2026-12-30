import { isDeepStrictEqual } from "node:util";
import type { Balances } from "@solitaire-clash/shared";
import type {
  EconomyStore,
  EconomyTransaction,
  EquippedCosmetics,
  LedgerEntry,
  TableMatch,
} from "./store.ts";

const NO_BALANCES: Balances = { coins: 0, gems: 0, xp: 0 };

/** Keeps everything in memory, for tests and local development. Runs one transaction at a time. */
export function createMemoryStore(): EconomyStore {
  const balances = new Map<string, Balances>();
  const items = new Map<string, Map<string, number>>();
  /** By player and key, see `entryId`. */
  const entries = new Map<string, LedgerEntry>();
  const equipped = new Map<string, EquippedCosmetics>();
  const tableMatches = new Map<string, TableMatch>();
  let lastTransaction: Promise<unknown> = Promise.resolve();

  async function run<T>(work: (tx: EconomyTransaction) => Promise<T>): Promise<T> {
    const undo: (() => void)[] = [];
    let finished = false;

    function set<K, V>(map: Map<K, V>, key: K, value: V): void {
      const before = map.get(key);
      undo.push(() => {
        if (before === undefined) map.delete(key);
        else map.set(key, before);
      });
      map.set(key, value);
    }

    /** Returns a copy, so callers cannot change stored data. */
    async function access<R>(action: () => R): Promise<R> {
      if (finished) throw new Error("The transaction has already ended");
      return structuredClone(action());
    }

    const tx: EconomyTransaction = {
      getAccount: (playerId) =>
        access(() => ({
          balances: balances.get(playerId) ?? NO_BALANCES,
          items: [...(items.get(playerId) ?? [])]
            .filter(([, count]) => count > 0)
            .map(([itemId, count]) => ({ itemId, count })),
        })),
      findEntry: (playerId, idempotencyKey) =>
        access(() => entries.get(entryId(playerId, idempotencyKey)) ?? null),
      listEntries: (playerId) =>
        access(() => [...entries.values()].filter((entry) => entry.playerId === playerId)),
      appendEntry: (entry) =>
        access(() => {
          const id = entryId(entry.playerId, entry.idempotencyKey);
          if (entries.has(id)) throw new Error("Duplicate idempotency key");
          const copy = structuredClone(entry);
          const owned = items.get(copy.playerId) ?? new Map<string, number>();
          checkResult(copy, balances.get(copy.playerId) ?? NO_BALANCES, owned);
          items.set(copy.playerId, owned);
          set(entries, id, copy);
          set(balances, copy.playerId, copy.event.balances);
          for (const { itemId, count } of copy.itemCounts) set(owned, itemId, count);
        }),
      getEquipped: (playerId) => access(() => equipped.get(playerId) ?? {}),
      setEquipped: (playerId, slot, itemId) =>
        access(() => {
          const { [slot]: _replaced, ...others } = equipped.get(playerId) ?? {};
          set(equipped, playerId, itemId === null ? others : { ...others, [slot]: itemId });
        }),
      findTableMatch: (matchId) => access(() => tableMatches.get(matchId) ?? null),
      saveTableMatch: (match) =>
        access(() => set(tableMatches, match.matchId, structuredClone(match))),
    };

    try {
      return await work(tx);
    } catch (error) {
      for (const step of undo.reverse()) step();
      throw error;
    } finally {
      finished = true;
    }
  }

  return {
    transaction(work) {
      const result = lastTransaction.then(() => run(work));
      lastTransaction = result.catch(() => {});
      return result;
    },
  };
}

function entryId(playerId: string, idempotencyKey: string): string {
  return JSON.stringify([playerId, idempotencyKey]);
}

/** Like the database, refuses an entry whose balances or counts do not follow from the account. */
function checkResult(
  { event, itemCounts }: LedgerEntry,
  before: Balances,
  owned: ReadonlyMap<string, number>,
): void {
  const balances = { ...before };
  for (const { currency, amount } of event.changes) balances[currency] += amount;
  const counts = event.items.map(({ itemId, quantity }) => ({
    itemId,
    count: (owned.get(itemId) ?? 0) + quantity,
  }));
  if (!isDeepStrictEqual(event.balances, balances) || !isDeepStrictEqual(itemCounts, counts)) {
    throw new Error("The entry does not follow from the account");
  }
}
