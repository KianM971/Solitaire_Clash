import {
  COSMETICS,
  type CosmeticSlot,
  DEFAULT_COSMETICS,
  findCosmetic,
  type ShopProduct,
} from "@solitaire-clash/shared";
import type { Product } from "./config.ts";
import { EconomyError } from "./errors.ts";
import type { Ledger } from "./ledger.ts";

export interface EquipRequest {
  readonly playerId: string;
  readonly slot: CosmeticSlot;
  readonly itemId: string;
}

/**
 * The products that are exactly one cosmetic, in the order of `COSMETICS`. Defaults are left out,
 * because everyone has them.
 */
export function findCosmeticProducts(
  products: ReadonlyMap<string, Product>,
): ReadonlyMap<string, Product> {
  return new Map(
    COSMETICS.filter(({ isDefault }) => !isDefault).flatMap(({ itemId }) =>
      [...products].filter(
        ([, { items }]) =>
          items.length === 1 && items[0]?.itemId === itemId && items[0].quantity === 1,
      ),
    ),
  );
}

/** What the app shows of the products from `findCosmeticProducts`. */
export function listShop(cosmeticProducts: ReadonlyMap<string, Product>): readonly ShopProduct[] {
  return [...cosmeticProducts].flatMap(([productId, { price, items }]) =>
    items.map(({ itemId }) => ({ productId, itemId, price })),
  );
}

/** What the player uses in every slot. */
export async function getEquipped(
  ledger: Ledger,
  playerId: string,
): Promise<Readonly<Record<CosmeticSlot, string>>> {
  const equipped = await ledger.store.transaction((tx) => tx.getEquipped(playerId));
  const inUse = (slot: CosmeticSlot) => {
    const itemId = equipped[slot];
    // A cosmetic can be removed from the game after somebody equipped it.
    return itemId !== undefined && findCosmetic(itemId)?.slot === slot
      ? itemId
      : DEFAULT_COSMETICS[slot];
  };
  return { cardFace: inUse("cardFace"), cardBack: inUse("cardBack"), table: inUse("table") };
}

/** Throws `notFound` if there is no such cosmetic for the slot, and `notOwned`. */
export async function equipCosmetic(
  ledger: Ledger,
  { playerId, slot, itemId }: EquipRequest,
): Promise<void> {
  const cosmetic = findCosmetic(itemId);
  if (cosmetic?.slot !== slot) throw new EconomyError("notFound", `No ${slot} ${itemId}`);

  await ledger.store.transaction(async (tx) => {
    if (cosmetic.isDefault) return tx.setEquipped(playerId, slot, null);
    const { items } = await tx.getAccount(playerId);
    if (!items.some((item) => item.itemId === itemId)) {
      throw new EconomyError("notOwned", `Does not own ${itemId}`, playerId);
    }
    // Also written if nothing changes, so that every request is answered with an `account`.
    await tx.setEquipped(playerId, slot, itemId);
  });
}
