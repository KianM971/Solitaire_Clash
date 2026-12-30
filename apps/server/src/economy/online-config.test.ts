import { COSMETICS, DEFAULT_COSMETICS } from "@solitaire-clash/shared";
import { afterEach, expect, test, vi } from "vitest";
import { loadDevEconomyConfig } from "./dev-config.ts";
import { createEconomy, createLedger, createMemoryStore } from "./index.ts";
import { loadOnlineEconomyConfig } from "./online-config.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

const NOT_SOLD = [
  "back.burgundy",
  "back.felt",
  "back.ivory",
  "face.ivory",
  "table.felt",
  "table.burgundy",
];

test("loads in production, and friend matches give the XP of the dev server but no coins", () => {
  const dev = loadDevEconomyConfig().rewards.matchPlayed;
  vi.stubEnv("NODE_ENV", "production");
  const online = loadOnlineEconomyConfig().rewards.matchPlayed;
  expect([...online.keys()]).toEqual([...dev.keys()]);
  for (const [id, { changes, items }] of online) {
    const xp = dev.get(id)?.changes.filter(({ currency }) => currency === "xp");
    expect({ changes, items }).toEqual({ changes: xp, items: [] });
  }
});

test("sells the 5 card backs and 5 tables of the design, and nothing else", () => {
  const { shop } = createEconomy(
    loadOnlineEconomyConfig(),
    createLedger({ store: createMemoryStore() }),
  );
  const known = COSMETICS.filter(({ isDefault }) => !isDefault).map(({ itemId }) => itemId);
  const sold = shop.map(({ itemId }) => itemId);
  expect(sold).toEqual(known.filter((itemId) => !NOT_SOLD.includes(itemId)));
  expect(sold.filter((itemId) => itemId.startsWith("back."))).toHaveLength(5);
  expect(sold.filter((itemId) => itemId.startsWith("table."))).toHaveLength(5);
  for (const { productId, itemId } of shop) expect(productId).toBe(itemId);
  expect([...loadOnlineEconomyConfig().products.keys()]).toHaveLength(10);
});

test("an old item cannot be bought, but its owner keeps it and can use it", async () => {
  const ledger = createLedger({ store: createMemoryStore() });
  const online = createEconomy(loadOnlineEconomyConfig(), ledger);
  const before = createEconomy(loadDevEconomyConfig(), ledger);
  await online.claimDailyReward("anna", Date.UTC(2027, 0, 1));
  for (const productId of NOT_SOLD) {
    const purchase = { playerId: "anna", purchaseId: productId, productId };
    await expect(online.buyCosmetic(purchase)).rejects.toMatchObject({ code: "notFound" });
    await expect(online.buyProduct(purchase)).rejects.toMatchObject({ code: "notFound" });
  }
  const itemId = "back.burgundy";
  await before.buyCosmetic({ playerId: "anna", purchaseId: "p", productId: itemId });
  await online.equipCosmetic({ playerId: "anna", slot: "cardBack", itemId });
  expect((await online.getAccount("anna")).items).toEqual([{ itemId, count: 1 }]);
  expect(await online.getEquipped("anna")).toEqual({ ...DEFAULT_COSMETICS, cardBack: itemId });
});
