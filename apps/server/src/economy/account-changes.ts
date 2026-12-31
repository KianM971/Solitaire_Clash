import { isTemporary } from "./errors.ts";
import type { EconomyStore, EconomyTransaction } from "./store.ts";

/** Must not throw: the change is already saved, and whoever made it would see an error. */
export type AccountListener = () => void;

/**
 * Calls `listener` after every saved change of that player's balances, items or equipped cosmetics.
 * Returns how to stop it.
 */
export type WatchAccount = (playerId: string, listener: AccountListener) => () => void;

/**
 * Adds change notifications to a store. They come from the store and not from the code that makes
 * the change, so no reward, purchase or equipped item can be forgotten. Works inside one server
 * process only.
 */
export function watchStore(inner: EconomyStore): {
  readonly store: EconomyStore;
  readonly watchAccount: WatchAccount;
} {
  const listeners = new Map<string, Set<AccountListener>>();
  /** Watched players whose change may have been saved, although the connection was lost. */
  const unsure = new Set<string>();

  async function transaction<T>(work: (tx: EconomyTransaction) => Promise<T>): Promise<T> {
    let changed = new Set<string>();
    let result: T;
    try {
      result = await inner.transaction((tx) => {
        // The store may run this again, and only what the last run changed counts.
        changed = new Set();
        return work(recordChanges(tx, changed));
      });
    } catch (error) {
      // Nobody hears about a change that was not saved. If it is not clear, repeating the change may
      // find it done and change nothing, so the listeners must hear about it in another way.
      if (isTemporary(error)) {
        for (const playerId of changed) if (listeners.has(playerId)) unsure.add(playerId);
      }
      throw error;
    }
    // The database answers again, so whoever may have missed something can read it now.
    for (const playerId of unsure) changed.add(playerId);
    unsure.clear();
    for (const playerId of changed) {
      for (const listener of [...(listeners.get(playerId) ?? [])]) listener();
    }
    return result;
  }

  return {
    store: { transaction },
    watchAccount(playerId, listener) {
      const ofPlayer = listeners.get(playerId) ?? new Set();
      listeners.set(playerId, ofPlayer.add(listener));
      return () => {
        ofPlayer.delete(listener);
        if (ofPlayer.size === 0 && listeners.get(playerId) === ofPlayer) listeners.delete(playerId);
      };
    },
  };
}

function recordChanges(tx: EconomyTransaction, changed: Set<string>): EconomyTransaction {
  return {
    getAccount: (playerId) => tx.getAccount(playerId),
    findEntry: (playerId, key) => tx.findEntry(playerId, key),
    listEntries: (playerId) => tx.listEntries(playerId),
    appendEntry: async (entry) => {
      await tx.appendEntry(entry);
      changed.add(entry.playerId);
    },
    getEquipped: (playerId) => tx.getEquipped(playerId),
    setEquipped: async (playerId, slot, itemId) => {
      await tx.setEquipped(playerId, slot, itemId);
      changed.add(playerId);
    },
    findTableMatch: (matchId) => tx.findTableMatch(matchId),
    saveTableMatch: (match) => tx.saveTableMatch(match),
  };
}
