/** Where a cosmetic is used. Cosmetics change only the look, never the game. */
export type CosmeticSlot = "cardFace" | "cardBack" | "table";

export interface Cosmetic {
  readonly itemId: string;
  readonly slot: CosmeticSlot;
  /** Everyone has the defaults. They are never sold and never listed as owned items. */
  readonly isDefault: boolean;
}

/**
 * Every cosmetic there is. Prices are not here, because the server's config decides them, and also
 * which ones are for sale. An id stays valid for whoever owns the item, even when it is not sold
 * any more.
 */
export const COSMETICS: readonly Cosmetic[] = [
  { itemId: "back.brass", slot: "cardBack", isDefault: true },
  { itemId: "back.candy", slot: "cardBack", isDefault: false },
  { itemId: "back.midnight", slot: "cardBack", isDefault: false },
  { itemId: "back.sakura", slot: "cardBack", isDefault: false },
  { itemId: "back.winter", slot: "cardBack", isDefault: false },
  { itemId: "back.pirate", slot: "cardBack", isDefault: false },
  { itemId: "back.burgundy", slot: "cardBack", isDefault: false },
  { itemId: "back.felt", slot: "cardBack", isDefault: false },
  { itemId: "back.ivory", slot: "cardBack", isDefault: false },
  { itemId: "face.modern", slot: "cardFace", isDefault: true },
  { itemId: "face.ivory", slot: "cardFace", isDefault: false },
  { itemId: "table.black", slot: "table", isDefault: true },
  { itemId: "table.velvet", slot: "table", isDefault: false },
  { itemId: "table.throne", slot: "table", isDefault: false },
  { itemId: "table.midnight", slot: "table", isDefault: false },
  { itemId: "table.lounge", slot: "table", isDefault: false },
  { itemId: "table.harbour", slot: "table", isDefault: false },
  { itemId: "table.felt", slot: "table", isDefault: false },
  { itemId: "table.burgundy", slot: "table", isDefault: false },
];

/** What a player uses until they equip something else. */
export const DEFAULT_COSMETICS: Readonly<Record<CosmeticSlot, string>> = {
  cardFace: "face.modern",
  cardBack: "back.brass",
  table: "table.black",
};

/** Null if there is no such cosmetic, for example because the app is older than the server. */
export function findCosmetic(itemId: string): Cosmetic | null {
  return COSMETICS.find((cosmetic) => cosmetic.itemId === itemId) ?? null;
}
