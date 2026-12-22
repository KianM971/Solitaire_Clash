import type { CosmeticSlot } from "@solitaire-clash/shared";
import { Platform, Settings } from "react-native";
import { useStore } from "zustand";
import { createCosmeticsStore, type Equipped } from "./cosmetics";
import type { SettingsStorage } from "./settings";

/** The same storage as in settingsStorage.ts, which keeps its own to itself. */
const phoneStorage: SettingsStorage =
  Platform.OS === "ios"
    ? {
        read: (key) => Settings.get(key),
        write: (key, value) => Settings.set({ [key]: value }),
      }
    : { read: () => undefined, write: () => {} };

const cosmeticsStore = createCosmeticsStore(phoneStorage);

/** Call it with `equipped` from the server's account state. The board changes at once. */
export function setEquipped(equipped: Equipped): void {
  cosmeticsStore.getState().setEquipped(equipped);
}

/** The item id in one slot. Renders again only when that slot changes. */
export function useEquipped(slot: CosmeticSlot): string {
  return useStore(cosmeticsStore, (state) => state.equipped[slot]);
}
