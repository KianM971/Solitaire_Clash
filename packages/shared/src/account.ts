import type { CosmeticSlot } from "./cosmetics.ts";
import type { BalanceChange, Balances, EconomyEvent } from "./economy.ts";
import type { ServerTime } from "./messages.ts";

/**
 * The Colyseus room for everything outside a match: profile, coins, daily reward, shop. The app
 * calls `client.create(ACCOUNT_ROOM)` with the same login as for a match, and can stay in it
 * during matches. Each room has one player.
 */
export const ACCOUNT_ROOM = "account";

/** In characters, as `parsePlayerName` counts them. That is not the `length` of the text. */
export const PLAYER_NAME_LENGTH = { min: 3, max: 20 } as const;

/** Invisible, but fine in these places: inside an emoji, or between letters, as in Persian. */
const JOINERS_AND_VARIANTS =
  /(?<=[\p{L}\p{Emoji}])\p{Variation_Selector}|(?<=[\p{L}\p{M}\p{Emoji}])[\u200C\u200D](?=[\p{L}\p{M}\p{Extended_Pictographic}])/gu;

/** U+2800 is a blank that Unicode counts as a symbol. */
const NOT_ALLOWED =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?:^| )\p{M}|\p{M}{6}/u;

/**
 * The name as it is stored, without spaces at the ends. Null if it is not allowed.
 *
 * Letters of every script, digits, symbols and emoji are fine. Accents do not count as characters,
 * and an emoji made of several parts counts once for each part. Several spaces become one. Not
 * allowed: line breaks and control characters, invisible characters, characters that change the
 * direction of the text, and more than 5 accents on one letter.
 *
 * The client and the server both use this, and a stored name comes out unchanged. Never cut a name
 * to make it fit, because that can break an emoji.
 */
export function parsePlayerName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value
    .normalize("NFC")
    .replace(/\p{Zs}+/gu, " ")
    .trim();
  const visible = name.replace(JOINERS_AND_VARIANTS, "");
  if (NOT_ALLOWED.test(visible)) return null;
  const { length } = [...visible.replace(/\p{M}/gu, "")];
  return length >= PLAYER_NAME_LENGTH.min && length <= PLAYER_NAME_LENGTH.max ? name : null;
}

export interface PlayerProfile {
  readonly playerId: string;
  readonly displayName: string;
  /** True until the player adds a way to sign in. */
  readonly isGuest: boolean;
  /** False once the player has used their one name change. */
  readonly canChangeName: boolean;
}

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
  readonly profile: PlayerProfile;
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
  /**
   * Allowed once per player, guest or not. Check the name with `parsePlayerName` first; the server
   * does too, and a refused name does not use up the change. The answer to a success is `account`.
   * After a lost answer, send the same name again: if it is already the player's name, that is a
   * success too, never an error. A running match keeps the old name.
   */
  readonly setDisplayName: { readonly displayName: string };
  /** Deletes the account and everything in it. Cannot be undone. */
  readonly deleteAccount: Record<string, never>;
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
  /** The account is gone. The server closes the room right after. */
  readonly accountDeleted: Record<string, never>;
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
      /** `parsePlayerName` does not allow this name. */
      | "invalidName"
      /** The one change is used up, and this is not the name the player already has. */
      | "nameAlreadyChanged"
      | "internal";
  };
}
