import type { CosmeticSlot } from "./cosmetics.ts";
import type { BalanceChange, Balances, EconomyEvent } from "./economy.ts";
import type { ServerTime } from "./messages.ts";

/**
 * The Colyseus room for everything outside a match: coins, the daily reward, the shop. The app
 * calls `client.create(ACCOUNT_ROOM)` with the same login as for a match, and can stay in it
 * during matches. Each room has one player.
 */
export const ACCOUNT_ROOM = "account";

export interface DailyReward {
  /** 1 to 7: the day that can be claimed now, or else the next one. */
  readonly day: number;
  readonly claimable: boolean;
  /** When the next server day starts (00:00 UTC). If `claimable`, the player has until then. */
  readonly nextClaimAt: ServerTime;
  /** What each of the 7 days gives. */
  readonly days: readonly (readonly BalanceChange[])[];
}

/** Something for sale. An item the player already owns stays in the list. */
export interface ShopProduct {
  readonly productId: string;
  readonly itemId: string;
  readonly price: { readonly currency: "coins" | "gems"; readonly amount: number };
}

export interface AccountSnapshot {
  /**
   * When the server sent this. Count down to `nextClaimAt` from here, because the phone's clock can
   * be wrong.
   */
  readonly serverTime: ServerTime;
  readonly balances: Balances;
  /** Owned items. The default cosmetics are not listed, because everyone has them. */
  readonly items: readonly { readonly itemId: string; readonly count: number }[];
  readonly equipped: Readonly<Record<CosmeticSlot, string>>;
  readonly daily: DailyReward;
  readonly shop: readonly ShopProduct[];
}

/** Messages the client sends in the account room. */
export interface AccountClientMessages {
  /** Asks for a fresh `account`, for example after coming back to the app. */
  readonly getAccount: Record<string, never>;
  readonly claimDaily: Record<string, never>;
  /**
   * Create `purchaseId` once per purchase and send the same one again when retrying. If that
   * purchase already went through, nothing is charged again and the answer is the same as for a
   * success: the original `economyEvent`, and `account`. It is never an error.
   */
  readonly buyProduct: { readonly purchaseId: string; readonly productId: string };
  readonly equip: { readonly slot: CosmeticSlot; readonly itemId: string };
}

/** Messages the server sends in the account room. */
export interface AccountServerMessages {
  /** After joining, after `getAccount`, and after every change, also one made by a match. */
  readonly account: AccountSnapshot;
  /**
   * A reward or purchase from this room. The reward for a match comes in the match room instead.
   * Ignore an event whose id was already handled.
   */
  readonly economyEvent: EconomyEvent;
  readonly accountError: {
    readonly request: keyof AccountClientMessages;
    readonly reason:
      | "notClaimable"
      | "insufficientFunds"
      /** Only for a new `purchaseId`. Repeating the purchase that bought the item is a success. */
      | "alreadyOwned"
      /** Equipping something the player does not have. */
      | "notOwned"
      /** No such product or item, or the item does not fit the slot. */
      | "notFound"
      | "internal";
  };
}
