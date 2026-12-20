import { describe, expect, test } from "vitest";
import { areItemsAllowed } from "./purchases.ts";
import {
  createBusyStore,
  createTestEconomy,
  draft,
  FAKE_CONFIG,
  giveCoins,
} from "./test-helpers.ts";

const purchase = { playerId: "anna", purchaseId: "p1", productId: "fakeFreezePack" };

describe("buyProduct", () => {
  test("takes coins and gives the items", async () => {
    const { economy, ledger } = createTestEconomy();
    await giveCoins(ledger, "anna", 100);
    expect(await economy.buyProduct(purchase)).toMatchObject({
      isNew: true,
      event: {
        type: "purchase",
        purchaseId: "p1",
        productId: "fakeFreezePack",
        changes: [{ currency: "coins", amount: -41 }],
        items: [{ itemId: "fakeFreeze", quantity: 3 }],
        balances: { coins: 59 },
      },
    });
    expect((await economy.getAccount("anna")).items).toEqual([{ itemId: "fakeFreeze", count: 3 }]);
  });

  test("takes gems", async () => {
    const { economy, ledger } = createTestEconomy();
    await ledger.apply(draft("anna", "gems", [{ currency: "gems", amount: 43 }]));
    await economy.buyProduct({ ...purchase, productId: "fakeGemPack" });
    expect(await economy.getAccount("anna")).toEqual({
      balances: { coins: 0, gems: 0, xp: 0 },
      items: [
        { itemId: "fakeFreeze", count: 5 },
        { itemId: "fakeShield", count: 1 },
      ],
    });
  });

  test("gives nothing to a player who cannot pay", async () => {
    const { economy, ledger } = createTestEconomy();
    await giveCoins(ledger, "anna", 40);
    await expect(economy.buyProduct(purchase)).rejects.toMatchObject({ code: "insufficientFunds" });
    expect(await economy.getAccount("anna")).toMatchObject({ balances: { coins: 40 }, items: [] });
  });

  test("charges a repeated request once, even after a price change", async () => {
    const { economy, ledger, withConfig } = createTestEconomy(createBusyStore(() => false));
    await giveCoins(ledger, "anna", 1_000);
    const results = await Promise.all([1, 2, 3].map(() => economy.buyProduct(purchase)));
    expect(results.filter(({ isNew }) => isNew)).toHaveLength(1);

    const products = { fakeFreezePack: { price: { gems: 1 }, items: { fakeFreeze: 1 } } };
    const again = await withConfig({ ...FAKE_CONFIG, products }).buyProduct(purchase);
    expect(again).toEqual({ ...results[0], isNew: false });
    expect((await economy.getAccount("anna")).balances.coins).toBe(1_000 - 41);
  });

  test("refuses a purchase id that was used for another product", async () => {
    const { economy, ledger } = createTestEconomy();
    await giveCoins(ledger, "anna", 100);
    await economy.buyProduct(purchase);
    const other = economy.buyProduct({ ...purchase, productId: "fakeGemPack" });
    await expect(other).rejects.toMatchObject({ code: "conflict" });
  });

  test("lets two players use the same purchase id", async () => {
    const { economy, ledger } = createTestEconomy();
    await giveCoins(ledger, "anna", 100);
    await giveCoins(ledger, "ben", 100);
    await economy.buyProduct(purchase);
    expect((await economy.buyProduct({ ...purchase, playerId: "ben" })).isNew).toBe(true);
  });

  test.each(["unknown", "constructor", "__proto__"])("refuses the product %j", async (id) => {
    const { economy } = createTestEconomy();
    await expect(economy.buyProduct({ ...purchase, productId: id })).rejects.toMatchObject({
      code: "notFound",
    });
  });

  test("refuses an empty purchase id", async () => {
    const { economy } = createTestEconomy();
    await expect(economy.buyProduct({ ...purchase, purchaseId: "" })).rejects.toMatchObject({
      code: "invalid",
    });
  });
});

test("items are never allowed in ranked modes", () => {
  expect(areItemsAllowed("ranked")).toBe(false);
  expect(areItemsAllowed("bestOf3")).toBe(false);
  expect(areItemsAllowed("arcade")).toBe(true);
});
