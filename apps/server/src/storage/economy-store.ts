import {
  and,
  asc,
  type Database,
  eq,
  equippedCosmetics,
  inventory,
  ledger,
  sql,
  wallets,
} from "@solitaire-clash/db";
import type { EconomyEvent } from "@solitaire-clash/shared";
import {
  CURRENCIES,
  type EconomyStore,
  type EconomyTransaction,
  type LedgerEntry,
} from "../economy/index.ts";
import { inTransaction } from "./database.ts";

/** Two requests looked for the same entry, found none, and both added it. */
const RACE_CONSTRAINTS = [
  "ledger_idempotency_key_unique",
  "ledger_purchase_id_unique",
  "ledger_friend_invite_once",
];

/**
 * Keeps the economy in Postgres. Player, match and entry ids must be UUIDs. A player needs a profile
 * before the first entry.
 */
export function createPostgresEconomyStore(db: Database): EconomyStore {
  return {
    transaction: (work) =>
      inTransaction(
        db,
        async (tx) => {
          let finished = false;
          const open = () => {
            if (finished) throw new Error("The transaction has already ended");
            return tx;
          };
          try {
            return await work(createEconomyTransaction(open));
          } finally {
            finished = true;
          }
        },
        RACE_CONSTRAINTS,
      ),
  };
}

/** `open` returns the transaction, or throws if it has ended. */
function createEconomyTransaction(open: () => Database): EconomyTransaction {
  return {
    async getAccount(playerId) {
      const [wallet] = await open().select().from(wallets).where(eq(wallets.playerId, playerId));
      const items = await open()
        .select({ itemId: inventory.itemId, count: inventory.quantity })
        .from(inventory)
        .where(and(eq(inventory.playerId, playerId), sql`${inventory.quantity} > 0`))
        .orderBy(asc(inventory.itemId));
      const { coins, gems, xp } = wallet ?? { coins: 0, gems: 0, xp: 0 };
      return { balances: { coins, gems, xp }, items };
    },

    async findEntry(playerId, idempotencyKey) {
      const [row] = await open()
        .select()
        .from(ledger)
        .where(and(eq(ledger.playerId, playerId), eq(ledger.idempotencyKey, idempotencyKey)));
      return row === undefined ? null : toEntry(row);
    },

    async listEntries(playerId) {
      const rows = await open()
        .select()
        .from(ledger)
        .where(eq(ledger.playerId, playerId))
        .orderBy(asc(ledger.seq));
      return rows.map(toEntry);
    },

    /** Only adds the row. A trigger changes the account, and refuses balances that are wrong. */
    async appendEntry(entry) {
      await open().insert(ledger).values(toRow(entry));
    },

    async getEquipped(playerId) {
      const rows = await open()
        .select()
        .from(equippedCosmetics)
        .where(eq(equippedCosmetics.playerId, playerId));
      return Object.fromEntries(rows.map(({ slot, itemId }) => [slot, itemId]));
    },

    async setEquipped(playerId, slot, itemId) {
      if (itemId === null) {
        await open()
          .delete(equippedCosmetics)
          .where(and(eq(equippedCosmetics.playerId, playerId), eq(equippedCosmetics.slot, slot)));
        return;
      }
      await open()
        .insert(equippedCosmetics)
        .values({ playerId, slot, itemId })
        .onConflictDoUpdate({
          target: [equippedCosmetics.playerId, equippedCosmetics.slot],
          set: { itemId },
        });
    },

    findTableMatch: refuseTableMatch,
    saveTableMatch: refuseTableMatch,
  };
}

/** Arcade comes later, and the database has no table for its entry fees yet. */
async function refuseTableMatch(): Promise<never> {
  throw new Error("Arcade matches with an entry fee cannot be stored in the database yet");
}

function toRow(entry: LedgerEntry): typeof ledger.$inferInsert {
  const { playerId, idempotencyKey, rewardId, event, itemCounts } = entry;
  const amounts = { coins: 0, gems: 0, xp: 0 };
  for (const { currency, amount } of event.changes) amounts[currency] += amount;
  return {
    id: event.id,
    playerId,
    idempotencyKey,
    type: event.type,
    reason: event.type === "rewardGranted" ? event.reason : null,
    rewardId,
    ...amounts,
    items: event.items,
    coinsAfter: event.balances.coins,
    gemsAfter: event.balances.gems,
    xpAfter: event.balances.xp,
    itemsAfter: itemCounts,
    matchId: event.type === "purchase" ? null : event.matchId,
    tableId: event.type === "entryFee" || event.type === "payout" ? event.tableId : null,
    purchaseId: event.type === "purchase" ? event.purchaseId : null,
    productId: event.type === "purchase" ? event.productId : null,
    createdAt: new Date(event.createdAt),
  };
}

function toEntry(row: typeof ledger.$inferSelect): LedgerEntry {
  const { coinsAfter, gemsAfter, xpAfter, itemsAfter } = row;
  if (coinsAfter === null || gemsAfter === null || xpAfter === null || itemsAfter === null) {
    throw new Error(`Ledger entry ${row.id} is from before balances were stored`);
  }
  return {
    // Found by its player, so it has one.
    playerId: row.playerId as string,
    idempotencyKey: row.idempotencyKey,
    rewardId: row.rewardId,
    event: {
      ...detailsOf(row),
      id: row.id,
      createdAt: row.createdAt.getTime(),
      changes: CURRENCIES.filter((currency) => row[currency] !== 0).map((currency) => ({
        currency,
        amount: row[currency],
      })),
      items: row.items,
      balances: { coins: coinsAfter, gems: gemsAfter, xp: xpAfter },
    },
    itemCounts: itemsAfter,
  };
}

type Details<Event> = Event extends EconomyEvent
  ? Omit<Event, "id" | "createdAt" | "changes" | "items" | "balances">
  : never;

/** What only some types of events have. Checks in the schema make sure that it is there. */
function detailsOf(row: typeof ledger.$inferSelect): Details<EconomyEvent> {
  const { type, matchId } = row;
  switch (type) {
    case "rewardGranted":
      return { type, reason: row.reason as NonNullable<typeof row.reason>, matchId };
    case "purchase":
      return { type, purchaseId: row.purchaseId as string, productId: row.productId as string };
    case "entryFee":
    case "payout":
      return { type, matchId: matchId as string, tableId: row.tableId as string };
  }
}
