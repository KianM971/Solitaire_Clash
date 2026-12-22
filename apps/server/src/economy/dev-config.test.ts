import { COSMETICS } from "@solitaire-clash/shared";
import { afterEach, expect, test, vi } from "vitest";
import { loadDevEconomyConfig } from "./dev-config.ts";
import { createEconomy, createLedger, createMemoryStore } from "./index.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("the placeholder numbers cannot be loaded in production", () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(() => loadDevEconomyConfig()).toThrow("Development only");
});

test("every cosmetic except the defaults is for sale under its own id", () => {
  const { products } = loadDevEconomyConfig();
  const sold = COSMETICS.filter(({ isDefault }) => !isDefault).map(({ itemId }) => itemId);
  expect([...products.keys()]).toEqual(sold);
  for (const itemId of sold) {
    expect(products.get(itemId)).toEqual({
      price: { currency: "coins", amount: 500 },
      items: [{ itemId, quantity: 1 }],
    });
  }
});

test("the daily reward cannot be claimed yet, and the next day starts at 00:00 UTC", () => {
  const economy = createEconomy(
    loadDevEconomyConfig(),
    createLedger({ store: createMemoryStore() }),
  );
  const midnight = Date.UTC(2027, 0, 1);
  const daily = economy.getDailyReward(midnight - 1);
  expect(daily).toMatchObject({ day: 1, claimable: false, nextClaimAt: midnight });
  expect(daily.days).toHaveLength(7);
  expect(daily.days[0]).toEqual([{ currency: "coins", amount: 25 }]);
  expect(daily.days[6]).toEqual([
    { currency: "coins", amount: 150 },
    { currency: "gems", amount: 5 },
  ]);
  expect(economy.getDailyReward(midnight).nextClaimAt).toBe(Date.UTC(2027, 0, 2));
});
