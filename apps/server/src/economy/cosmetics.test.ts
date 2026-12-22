import { DEFAULT_COSMETICS } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import type { Ledger, ProductInput } from "./index.ts";
import {
  createBusyStore,
  createTestEconomy,
  draft,
  FAKE_CONFIG,
  giveCoins,
} from "./test-helpers.ts";

const PRICE = { coins: 59 };
/** Not in the order of `COSMETICS`, and with products that do not belong in the shop. */
const PRODUCTS: Readonly<Record<string, ProductInput>> = {
  ...FAKE_CONFIG.products,
  fakeTable: { price: { gems: 61 }, items: { "table.felt": 1 } },
  fakeBack: { price: PRICE, items: { "back.felt": 1 } },
  fakeDefault: { price: PRICE, items: { "back.brass": 1 } },
  fakeTwoOfOne: { price: PRICE, items: { "back.ivory": 2 } },
  fakeBundle: { price: PRICE, items: { "back.felt": 1, fakeFreeze: 1 } },
};
const back = { playerId: "anna", purchaseId: "p1", productId: "fakeBack" };
const equipBack = { playerId: "anna", slot: "cardBack", itemId: "back.felt" } as const;

function createShop(store?: Parameters<typeof createTestEconomy>[0]) {
  const { ledger, withConfig } = createTestEconomy(store);
  const withProducts = (products: Readonly<Record<string, ProductInput>>) =>
    withConfig({ ...FAKE_CONFIG, products });
  return { ledger, withProducts, economy: withProducts(PRODUCTS) };
}

const giveItem = (ledger: Ledger, itemId: string, quantity = 1) =>
  ledger.apply(draft("anna", `${itemId} ${quantity}`, [], [{ itemId, quantity }]));

test("the shop lists the products that are one cosmetic, in the order of COSMETICS", () => {
  expect(createShop().economy.shop).toEqual([
    { productId: "fakeBack", itemId: "back.felt", price: { currency: "coins", amount: 59 } },
    { productId: "fakeTable", itemId: "table.felt", price: { currency: "gems", amount: 61 } },
  ]);
});

describe("buying a cosmetic", () => {
  test.each([
    "fakeDefault",
    "fakeTwoOfOne",
    "fakeBundle",
    "fakeFreezePack",
    "unknown",
    "constructor",
    "__proto__",
  ])("refuses %s, which is not in the shop", async (productId) => {
    const { economy, ledger } = createShop();
    await giveCoins(ledger, "anna", 1_000);
    await expect(economy.buyCosmetic({ ...back, productId })).rejects.toMatchObject({
      code: "notFound",
    });
    expect((await economy.getAccount("anna")).balances.coins).toBe(1_000);
  });

  test("refuses an owned one, wherever it came from, before looking at the coins", async () => {
    const { economy, ledger } = createShop();
    await giveItem(ledger, "back.felt");
    for (const productId of ["fakeBack", "fakeBundle"]) {
      await expect(economy.buyProduct({ ...back, productId })).rejects.toMatchObject({
        code: "alreadyOwned",
        playerId: "anna",
      });
    }
  });

  test("charges once for simultaneous purchases with different ids", async () => {
    let runs = 0;
    const { economy, ledger } = createShop(createBusyStore(() => runs++ % 2 === 0));
    await giveCoins(ledger, "anna", 1_000);
    const results = await Promise.allSettled(
      [1, 2, 3].map((id) => economy.buyCosmetic({ ...back, purchaseId: `p${id}` })),
    );
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason.code).toBe("alreadyOwned");
    }
    expect(await economy.getAccount("anna")).toEqual({
      balances: { coins: 1_000 - 59, gems: 0, xp: 0 },
      items: [{ itemId: "back.felt", count: 1 }],
    });
  });

  test("a repeat succeeds although it is owned, even after it left the shop", async () => {
    const { economy, ledger, withProducts } = createShop(createBusyStore(() => false));
    await giveCoins(ledger, "anna", 1_000);
    const results = await Promise.all([economy.buyCosmetic(back), economy.buyCosmetic(back)]);
    expect(results.map(({ isNew }) => isNew).sort()).toEqual([false, true]);
    const later = await withProducts({}).buyCosmetic(back);
    expect(later).toEqual({ ...results[0], isNew: false });
    expect((await economy.getAccount("anna")).balances.coins).toBe(1_000 - 59);
  });

  test("a purchase id used for another product is a conflict", async () => {
    const { economy, ledger } = createShop();
    await giveCoins(ledger, "anna", 1_000);
    await economy.buyCosmetic(back);
    const before = await economy.getAccount("anna");
    for (const productId of ["fakeTable", "unknown"]) {
      await expect(economy.buyCosmetic({ ...back, productId })).rejects.toMatchObject({
        code: "conflict",
      });
    }
    expect(await economy.getAccount("anna")).toEqual(before);
  });

  test("power-ups can still be bought again and again", async () => {
    const { economy, ledger } = createShop();
    await giveCoins(ledger, "anna", 1_000);
    for (const purchaseId of ["p1", "p2"]) {
      await economy.buyProduct({ ...back, purchaseId, productId: "fakeFreezePack" });
    }
    expect((await economy.getAccount("anna")).items).toEqual([{ itemId: "fakeFreeze", count: 6 }]);
  });
});

describe("equipping", () => {
  test("uses an owned item, and the default again, without a ledger entry", async () => {
    const { economy, ledger } = createShop();
    expect(await economy.getEquipped("anna")).toEqual(DEFAULT_COSMETICS);
    await giveItem(ledger, "back.felt");
    await economy.equipCosmetic(equipBack);
    await economy.equipCosmetic(equipBack);
    expect(await economy.getEquipped("anna")).toEqual({
      ...DEFAULT_COSMETICS,
      cardBack: "back.felt",
    });
    expect(await economy.getEquipped("ben")).toEqual(DEFAULT_COSMETICS);

    await economy.equipCosmetic({ ...equipBack, itemId: "back.brass" });
    expect(await economy.getEquipped("anna")).toEqual(DEFAULT_COSMETICS);
    await ledger.store.transaction(async (tx) => {
      // The database has no row for a default.
      expect(await tx.getEquipped("anna")).toEqual({});
      expect(await tx.listEntries("anna")).toHaveLength(1);
    });
  });

  test.each([
    ["an item that is not owned", { itemId: "back.ivory" }, "notOwned"],
    ["an owned item in the wrong slot", { slot: "table" }, "notFound"],
    ["a default in the wrong slot", { itemId: "table.black" }, "notFound"],
    ["an owned item that is no cosmetic", { itemId: "fakeFreeze" }, "notFound"],
    ["an unknown item", { itemId: "constructor" }, "notFound"],
  ] as const)("refuses %s", async (_, change, code) => {
    const { economy, ledger } = createShop();
    await giveItem(ledger, "back.felt");
    await giveItem(ledger, "fakeFreeze");
    await economy.equipCosmetic(equipBack);
    const refused = economy.equipCosmetic({ ...equipBack, ...change });
    await expect(refused).rejects.toMatchObject({ code });
    expect((await economy.getEquipped("anna")).cardBack).toBe("back.felt");
  });

  test("a repeated transaction equips once and is reported once", async () => {
    let retries = 0;
    const { economy, ledger } = createShop(createBusyStore(() => retries-- > 0));
    await giveItem(ledger, "back.felt");
    let calls = 0;
    economy.watchAccount("anna", () => calls++);
    retries = 2;
    await economy.equipCosmetic(equipBack);
    expect(calls).toBe(1);
    expect((await economy.getEquipped("anna")).cardBack).toBe("back.felt");
  });

  test("an equipped item that is unknown now, or in the wrong slot, becomes the default", async () => {
    const { economy, ledger } = createShop();
    await giveItem(ledger, "back.removed");
    await giveItem(ledger, "back.felt");
    await ledger.store.transaction(async (tx) => {
      await tx.setEquipped("anna", "cardBack", "back.removed");
      await tx.setEquipped("anna", "table", "back.felt");
    });
    expect(await economy.getEquipped("anna")).toEqual(DEFAULT_COSMETICS);
  });
});
