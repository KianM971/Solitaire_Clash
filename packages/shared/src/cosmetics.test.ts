import { expect, test } from "vitest";
import { COSMETICS, type CosmeticSlot, DEFAULT_COSMETICS, findCosmetic } from "./index.ts";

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

test("has the card backs and tables of the SoliClash design, and the older ones stay valid", () => {
  const idsIn = (slot: CosmeticSlot) =>
    COSMETICS.filter((item) => item.slot === slot && !item.isDefault).map(({ itemId }) => itemId);
  expect(idsIn("cardBack")).toEqual([
    ...["back.candy", "back.midnight", "back.sakura", "back.winter", "back.pirate"],
    ...["back.burgundy", "back.felt", "back.ivory"],
  ]);
  expect(idsIn("table")).toEqual([
    ...["table.velvet", "table.throne", "table.midnight", "table.lounge", "table.harbour"],
    ...["table.felt", "table.burgundy"],
  ]);
});
