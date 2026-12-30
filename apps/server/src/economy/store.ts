import type { Balances, CosmeticSlot, EconomyEvent } from "@solitaire-clash/shared";

export interface ItemCount {
  readonly itemId: string;
  readonly count: number;
}

export interface Account {
  readonly balances: Balances;
  /** Items the player owns, in any order. Items with a count of 0 are left out. */
  readonly items: readonly ItemCount[];
}

/** The cosmetics a player chose. A slot with the default is left out. */
export type EquippedCosmetics = Readonly<Partial<Record<CosmeticSlot, string>>>;

/** One change to one player's account. Never edited or removed once written. */
export interface LedgerEntry {
  readonly playerId: string;
  /** Unique for this player. Never contains the player id, because it outlives the account. */
  readonly idempotencyKey: string;
  /** Which configured reward was granted. Null for everything that is not a reward. */
  readonly rewardId: string | null;
  /** What the client is told. Its `id`, `createdAt` and `balances` are those of the entry. */
  readonly event: EconomyEvent;
  /** New counts of the items this entry changed. */
  readonly itemCounts: readonly ItemCount[];
}

export type TableOutcome =
  | { readonly type: "won"; readonly winnerId: string }
  | { readonly type: "draw" }
  | { readonly type: "cancelled" };

/** An Arcade match with an entry fee. Keeps the terms it started with if the config changes. */
export interface TableMatch {
  readonly matchId: string;
  readonly tableId: string;
  readonly playerIds: readonly [string, string];
  /** Coins paid by each player. */
  readonly entryFee: number;
  /** Coins the house keeps when there is a winner. */
  readonly houseCut: number;
  /** Null until the match has ended. */
  readonly outcome: TableOutcome | null;
}

/**
 * Where the economy is stored. Any implementation must guarantee:
 *
 * - All writes of a transaction are saved together, or none if `work` throws.
 * - Transactions are serializable: the result is as if they had run one after another.
 * - A transaction that lost against a simultaneous one is run again, not reported as an error.
 *   `work` can therefore run more than once and must have no effects outside of `tx`.
 * - A lost connection rejects with an error that `isTemporary` recognizes. It is not run again here,
 *   and nobody knows whether it was saved.
 *
 * In Postgres: isolation level SERIALIZABLE, run again on serialization failures, deadlocks and
 * unique violations of `idempotencyKey` (per player) or `matchId`. Amounts need `bigint` columns.
 */
export interface EconomyStore {
  /** Do not start a transaction inside another one. */
  transaction<T>(work: (tx: EconomyTransaction) => Promise<T>): Promise<T>;
}

export interface EconomyTransaction {
  /** A player without entries has an empty account. */
  getAccount(playerId: string): Promise<Account>;
  findEntry(playerId: string, idempotencyKey: string): Promise<LedgerEntry | null>;
  /** All entries of a player, oldest first. */
  listEntries(playerId: string): Promise<readonly LedgerEntry[]>;
  /**
   * Adds an entry and sets the account to its `balances` and `itemCounts`. There is no other way to
   * change those. Rejects if they do not follow from the account and the changes of the entry, or if
   * the player already has an entry with this key. Only the ledger calls this.
   */
  appendEntry(entry: LedgerEntry): Promise<void>;

  /** Empty for a player who never equipped anything. */
  getEquipped(playerId: string): Promise<EquippedCosmetics>;
  /**
   * Equips an item, or the default if `itemId` is null. Not a ledger entry, because balances and
   * items stay as they are. The caller checks that the item fits the slot and that the player owns
   * it: the database refuses an item that was never in the player's inventory, also a default.
   */
  setEquipped(playerId: string, slot: CosmeticSlot, itemId: string | null): Promise<void>;

  findTableMatch(matchId: string): Promise<TableMatch | null>;
  /** Adds the match, or replaces the one with the same `matchId`. */
  saveTableMatch(match: TableMatch): Promise<void>;
}
