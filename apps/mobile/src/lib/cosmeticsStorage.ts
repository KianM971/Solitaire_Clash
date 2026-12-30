import type { CosmeticSlot } from "@solitaire-clash/shared";
import { useStore } from "zustand";
import { createCosmeticsStore, type Equipped } from "./cosmetics";
import { phoneStorage } from "./settingsStorage";

const cosmeticsStore = createCosmeticsStore(phoneStorage);

/** Call it with `equipped` from the server's account state. The board changes at once. */
export function setEquipped(equipped: Equipped): void {
  cosmeticsStore.getState().setEquipped(equipped);
}

/** The item id in one slot. Renders again only when that slot changes. */
export function useEquipped(slot: CosmeticSlot): string {
  return useStore(cosmeticsStore, (state) => state.equipped[slot]);
}
