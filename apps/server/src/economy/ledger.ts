import { isDeepStrictEqual } from "node:util";
import type { Currency, EconomyEvent } from "@solitaire-clash/shared";
import { type WatchAccount, watchStore } from "./account-changes.ts";
import { EconomyError } from "./errors.ts";
import type { Account, EconomyStore, EconomyTransaction, LedgerEntry } from "./store.ts";

type WithoutResult<Event> = Event extends EconomyEvent
  ? Omit<Event, "id" | "createdAt" | "balances">
  : never;

/** A change to make to one account. The ledger adds the id, the time and the new balances. */
export interface EntryDraft {
  readonly playerId: string;
  /**
   * Names this change to this player. However often it is sent, it is applied at most once. Two
   * players can have the same key. It must not contain the player id. See `keyFrom`.
   */
  readonly idempotencyKey: string;
  readonly rewardId: string | null;
  readonly event: WithoutResult<EconomyEvent>;
}

export interface LedgerResult {
  readonly playerId: string;
  /** Send this to the player. */
  readonly event: EconomyEvent;
  /** False if the change had already been made earlier. `event` is then the original one. */
  readonly isNew: boolean;
}

/** The only way to change coins, gems, xp and inventory. */
export interface Ledger {
  /** Always use this store, never the one from `LedgerOptions`: that one does not notify. */
  readonly store: EconomyStore;
  readonly watchAccount: WatchAccount;
  getAccount(playerId: string): Promise<Account>;
  /**
   * Makes a change in a transaction of its own. Throws an `EconomyError` and changes nothing if the
   * player cannot pay. The key then stays unused, so the same change can be tried again later.
   */
  apply(draft: EntryDraft): Promise<LedgerResult>;
  /** Makes a change as part of a larger transaction. Let its errors through, so all is undone. */
  applyIn(tx: EconomyTransaction, draft: EntryDraft): Promise<LedgerResult>;
}

export interface LedgerOptions {
  readonly store: EconomyStore;
  /** Server time in ms. */
  readonly now?: () => number;
  readonly newId?: () => string;
}

export const CURRENCIES: readonly Currency[] = ["coins", "gems", "xp"];

export function createLedger(options: LedgerOptions): Ledger {
  const { now = Date.now, newId = () => crypto.randomUUID() } = options;
  const { store, watchAccount } = watchStore(options.store);

  async function applyIn(tx: EconomyTransaction, draft: EntryDraft): Promise<LedgerResult> {
    checkDraft(draft);
    const { playerId, idempotencyKey, rewardId } = draft;

    const earlier = await tx.findEntry(playerId, idempotencyKey);
    if (earlier !== null) {
      if (!isDeepStrictEqual(contentOf(earlier), contentOf(draft))) {
        throw new EconomyError("conflict", `Key ${idempotencyKey} was used for another change`);
      }
      return earlierResult(earlier);
    }

    const account = await tx.getAccount(playerId);
    const balances = { ...account.balances };
    for (const { currency, amount } of draft.event.changes) {
      balances[currency] += amount;
      checkTotal(balances[currency], "insufficientFunds", currency, playerId);
    }
    const itemCounts = draft.event.items.map(({ itemId, quantity }) => {
      const owned = account.items.find((item) => item.itemId === itemId)?.count ?? 0;
      checkTotal(owned + quantity, "insufficientItems", itemId, playerId);
      return { itemId, count: owned + quantity };
    });

    const event: EconomyEvent = { ...draft.event, id: newId(), createdAt: now(), balances };
    await tx.appendEntry({ playerId, idempotencyKey, rewardId, event, itemCounts });
    return { playerId, event, isNew: true };
  }

  return {
    store,
    watchAccount,
    getAccount: (playerId) => store.transaction((tx) => tx.getAccount(playerId)),
    apply: (draft) => store.transaction((tx) => applyIn(tx, draft)),
    applyIn,
  };
}

export function earlierResult(entry: LedgerEntry): LedgerResult {
  return { playerId: entry.playerId, event: entry.event, isNew: false };
}

/** Joins the parts of an idempotency key so that different parts never give the same key. */
export function keyFrom(...parts: readonly string[]): string {
  if (parts.includes("")) throw new EconomyError("invalid", "Ids must not be empty");
  return JSON.stringify(parts);
}

function checkDraft({ playerId, idempotencyKey, event }: EntryDraft): void {
  const currencies = event.changes.map(({ currency }) => currency);
  const itemIds = event.items.map(({ itemId }) => itemId);
  const amounts = [
    ...event.changes.map(({ amount }) => amount),
    ...event.items.map(({ quantity }) => quantity),
  ];
  if ([playerId, idempotencyKey, ...itemIds].includes("")) {
    throw new EconomyError("invalid", "Ids must not be empty");
  }
  // The key is kept when the account is deleted, and must not say whose it was.
  if (idempotencyKey.includes(playerId)) {
    throw new EconomyError("invalid", "A key must not contain the player id");
  }
  if (amounts.length === 0) throw new EconomyError("invalid", "An entry must change something");
  if (!amounts.every((amount) => Number.isSafeInteger(amount) && amount !== 0)) {
    throw new EconomyError("invalid", "Amounts must be whole numbers other than 0");
  }
  if (!currencies.every((currency) => CURRENCIES.includes(currency))) {
    throw new EconomyError("invalid", "Unknown currency");
  }
  if (new Set(currencies).size !== currencies.length || new Set(itemIds).size !== itemIds.length) {
    throw new EconomyError("invalid", "An entry must list each currency and item only once");
  }
}

function checkTotal(
  total: number,
  tooLow: "insufficientFunds" | "insufficientItems",
  name: string,
  playerId: string,
): void {
  if (total < 0) throw new EconomyError(tooLow, `Not enough ${name}`, playerId);
  if (!Number.isSafeInteger(total))
    throw new EconomyError("overflow", `Too much ${name}`, playerId);
}

/** What the caller asked for, in a fixed order, without what the ledger added. */
function contentOf({ playerId, rewardId, event }: EntryDraft | LedgerEntry) {
  return {
    playerId,
    rewardId,
    ...event,
    changes: [...event.changes].sort((a, b) => (a.currency < b.currency ? -1 : 1)),
    items: [...event.items].sort((a, b) => (a.itemId < b.itemId ? -1 : 1)),
    id: null,
    createdAt: null,
    balances: null,
  };
}
