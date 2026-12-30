import {
  type AccountSnapshot,
  COSMETICS,
  DEFAULT_COSMETICS,
  type ShopProduct,
} from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import type { AccountState } from "../../lib/account.ts";
import { ITEM_NAMES, itemsFor, offerFor, priceText } from "./items.ts";

const product = (itemId: string, currency = "coins"): ShopProduct => ({
  productId: `buy.${itemId}`,
  itemId,
  price: { currency: currency as "coins", amount: 500 },
});
const FELT = product("back.felt");

function account(shop: readonly ShopProduct[], coins = 600): AccountSnapshot {
  return {
    serverTime: 0,
    profile: { playerId: "kim", displayName: "Kim", isGuest: true, canChangeName: false },
    balances: { coins, gems: 0, xp: 0 },
    items: [],
    equipped: DEFAULT_COSMETICS,
    daily: { day: 1, claimable: false, nextClaimAt: 1, days: [] },
    shop,
  };
}

describe("items", () => {
  const states = (equipped: string, state: Pick<AccountState, "account" | "ownedItems">) =>
    itemsFor("cardBack", equipped, state).map((item) => `${item.itemId} ${item.state}`);

  it("shows what is equipped, owned and for sale", () => {
    const shop = [FELT, product("back.ivory"), product("table.felt")];
    expect(
      states("back.burgundy", { account: account(shop), ownedItems: ["back.burgundy"] }),
    ).toEqual([
      "back.brass owned",
      "back.burgundy equipped",
      "back.felt locked",
      "back.ivory locked",
    ]);
  });

  it("hides what it does not know and what is not for sale", () => {
    const shop = [product("back.from-a-newer-server"), product("back.felt", "rubies")];
    const ownedItems = ["back.also-new", "powerup.freeze"];
    expect(states("back.brass", { account: account(shop), ownedItems })).toEqual([
      "back.brass equipped",
    ]);
  });

  it("shows only the player's own without an account", () => {
    expect(states("back.felt", { account: null, ownedItems: ["back.felt"] })).toEqual([
      "back.brass owned",
      "back.felt equipped",
    ]);
  });

  it("has a name for every cosmetic", () => {
    expect(Object.keys(ITEM_NAMES).sort()).toEqual(COSMETICS.map(({ itemId }) => itemId).sort());
  });

  it("never shows two items of a slot under the same name", () => {
    for (const slot of ["cardFace", "cardBack", "table"] as const) {
      const shop = COSMETICS.map(({ itemId }) => product(itemId));
      const names = itemsFor(slot, DEFAULT_COSMETICS[slot], {
        account: account(shop),
        ownedItems: [],
      }).map(({ name }) => name);
      expect(names).toHaveLength(COSMETICS.filter((item) => item.slot === slot).length);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});

describe("offer", () => {
  const offer = (change: Partial<AccountState> = {}) =>
    offerFor(FELT, {
      connection: "connected",
      account: account([FELT]),
      purchase: null,
      ...change,
    });
  const purchase = (status: "sending" | "failed", productId = FELT.productId) =>
    ({
      productId,
      itemId: "back.felt",
      status,
      failure: status === "failed" ? "internal" : null,
    }) as const;

  it("can be bought with enough coins", () => {
    expect(offer()).toEqual({ canBuy: true, note: null });
    expect(offer({ account: account([FELT], 500) }).canBuy).toBe(true);
  });

  it("says how many coins are missing", () => {
    expect(offer({ account: account([FELT], 380) })).toEqual({
      canBuy: false,
      note: "You need 120 more coins.",
    });
    expect(offer({ account: account([FELT], 499) }).note).toBe("You need 1 more coin.");
  });

  it("cannot be bought offline or while a purchase runs", () => {
    expect(offer({ connection: "offline" }).canBuy).toBe(false);
    expect(offer({ purchase: purchase("sending") })).toEqual({ canBuy: false, note: "Buying…" });
    expect(offer({ purchase: purchase("sending", "other") }).canBuy).toBe(false);
    expect(offer({ purchase: purchase("sending"), connection: "offline" }).note).toMatch(/once/);
  });

  it("can be tried again after an error, which is not shown for another item", () => {
    expect(offer({ purchase: purchase("failed") })).toMatchObject({ canBuy: true });
    expect(offer({ purchase: purchase("failed") }).note).not.toBeNull();
    expect(offer({ purchase: purchase("failed", "other") }).note).toBeNull();
  });
});

it("writes prices", () => {
  expect(priceText({ currency: "coins", amount: 500 })).toBe("500 coins");
  expect(priceText({ currency: "gems", amount: 1 })).toBe("1 gem");
});
