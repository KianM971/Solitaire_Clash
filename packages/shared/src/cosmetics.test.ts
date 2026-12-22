import { expect, test } from "vitest";
import { COSMETICS, DEFAULT_COSMETICS, findCosmetic } from "./index.ts";

test("every item id is unique", () => {
  const ids = COSMETICS.map(({ itemId }) => itemId);
  expect(new Set(ids).size).toBe(ids.length);
});

test("every slot has exactly one default, and it is the one in DEFAULT_COSMETICS", () => {
  const defaults = COSMETICS.filter(({ isDefault }) => isDefault);
  expect(Object.fromEntries(defaults.map(({ slot, itemId }) => [slot, itemId]))).toEqual(
    DEFAULT_COSMETICS,
  );
  expect(defaults).toHaveLength(Object.keys(DEFAULT_COSMETICS).length);
});

test("finds a cosmetic by its id", () => {
  expect(findCosmetic("table.felt")).toMatchObject({ slot: "table", isDefault: false });
  expect(findCosmetic("table.gold")).toBeNull();
  expect(findCosmetic("constructor")).toBeNull();
});
