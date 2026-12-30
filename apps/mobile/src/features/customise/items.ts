/** What the customise screens show, worked out from the account. No React, so it can be tested. */
import {
  type AccountSnapshot,
  COSMETICS,
  type CosmeticSlot,
  type ShopProduct,
} from "@solitaire-clash/shared";
import type { AccountState, Failure } from "../../lib/account.ts";
import type { ItemState } from "../../ui/ItemFrame.tsx";

export const ITEM_NAMES: Readonly<Record<string, string>> = {
  "back.brass": "Royal Flush",
  "back.candy": "Candy Kingdom",
  "back.midnight": "Midnight Casino",
  "back.sakura": "Sakura Palace",
  "back.winter": "Winter Royals",
  "back.pirate": "Pirate’s Fortune",
  "back.burgundy": "Burgundy",
  "back.felt": "Felt",
  "back.ivory": "Ivory",
  "face.modern": "Modern",
  "face.ivory": "Ivory",
  "table.black": "Club Room",
  "table.velvet": "Royal Velvet",
  "table.throne": "Throne Room",
  "table.midnight": "Midnight Gold",
  "table.lounge": "Lucky Lounge",
  "table.harbour": "Harbour Den",
  "table.felt": "Felt",
  "table.burgundy": "Burgundy",
};

export type Price = ShopProduct["price"];

export interface CustomiseItem {
  readonly itemId: string;
  readonly name: string;
  readonly state: ItemState;
  /** Only for a locked item. */
  readonly product: ShopProduct | null;
}

/**
 * Everything the player has, then everything that is for sale, in the order of the contract. An
 * item or a currency this version of the app does not know is left out, and so is one that is not
 * for sale (any more). Without an account, for example offline, only the player's own are left.
 */
export function itemsFor(
  slot: CosmeticSlot,
  equipped: string,
  { account, ownedItems }: Pick<AccountState, "account" | "ownedItems">,
): readonly CustomiseItem[] {
  const inSlot = COSMETICS.filter((cosmetic) => cosmetic.slot === slot);
  return inSlot.flatMap(({ itemId, isDefault }): CustomiseItem[] => {
    const name = ITEM_NAMES[itemId] ?? itemId;
    if (itemId === equipped) return [{ itemId, name, state: "equipped", product: null }];
    if (isDefault || ownedItems.includes(itemId)) {
      return [{ itemId, name, state: "owned", product: null }];
    }
    const product = account?.shop.find((candidate) => candidate.itemId === itemId);
    if (product === undefined || !isKnownPrice(product.price)) return [];
    return [{ itemId, name, state: "locked", product }];
  });
}

function isKnownPrice({ currency }: Price): boolean {
  return currency === "coins" || currency === "gems";
}

export function priceText({ amount, currency }: Price): string {
  return `${amount} ${amount === 1 ? currency.slice(0, -1) : currency}`;
}

/** What the player still needs for it. Zero if there is enough. */
export function missingFor(price: Price, account: AccountSnapshot | null): number {
  return Math.max(0, price.amount - (account?.balances[price.currency] ?? 0));
}

export interface Offer {
  readonly canBuy: boolean;
  /** Why not, or how the last try went. Null if there is nothing to say. */
  readonly note: string | null;
}

export function offerFor(
  product: ShopProduct,
  { connection, account, purchase }: Pick<AccountState, "connection" | "account" | "purchase">,
): Offer {
  const isThis = purchase?.productId === product.productId;
  if (purchase?.status === "sending") {
    if (!isThis) return { canBuy: false, note: "Your last purchase is still running." };
    return {
      canBuy: false,
      note:
        connection === "connected"
          ? "Buying…"
          : "Connection lost. We finish this purchase once you're back online. You pay only once.",
    };
  }
  if (connection === "connecting") return { canBuy: false, note: "Connecting…" };
  if (connection === "offline") {
    return { canBuy: false, note: "You're offline. Connect to the internet to buy this." };
  }
  const { price } = product;
  const missing = missingFor(price, account);
  if (missing > 0) {
    const more = priceText({ ...price, amount: missing }).replace(" ", " more ");
    return { canBuy: false, note: `You need ${more}.` };
  }
  // Paid for, and the server's new account is about to say so.
  if (isThis && purchase.status === "done") return { canBuy: false, note: null };
  return {
    canBuy: true,
    note: isThis && purchase.failure !== null ? failureText(purchase.failure) : null,
  };
}

export function failureText(failure: Failure): string {
  switch (failure) {
    case "noAnswer":
      return "The connection was lost. Please try again.";
    case "insufficientFunds":
      return "That was more than you have.";
    case "alreadyOwned":
      return "You already have this.";
    case "notFound":
      return "This is not available any more.";
    default:
      return "That didn't work. Please try again.";
  }
}

/** The line above the items. */
export function statusText({
  connection,
  equipping,
}: Pick<AccountState, "connection" | "equipping">): string | null {
  if (connection === "offline") {
    return "You're offline. Your look stays, but you can't change or buy anything right now.";
  }
  if (connection === "connecting") return "Connecting…";
  if (equipping?.failure != null) return failureText(equipping.failure);
  return null;
}
