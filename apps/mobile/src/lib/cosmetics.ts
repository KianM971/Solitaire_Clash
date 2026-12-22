/**
 * The card face, card back and table the player uses. Kept on this phone, so the board looks right
 * offline. The server decides what is equipped; this only remembers it. Pure, like settings.ts.
 */
import { type CosmeticSlot, DEFAULT_COSMETICS, findCosmetic } from "@solitaire-clash/shared";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { SettingsStorage } from "./settings";

export type Equipped = Readonly<Record<CosmeticSlot, string>>;

export interface CosmeticsState {
  /** Only ids that this version of the app knows. */
  readonly equipped: Equipped;
  /** Shows and remembers what the server says. An id this app does not know becomes the default. */
  readonly setEquipped: (equipped: Equipped) => void;
}

const SLOTS = Object.keys(DEFAULT_COSMETICS) as CosmeticSlot[];

export function createCosmeticsStore(storage: SettingsStorage): StoreApi<CosmeticsState> {
  return createStore<CosmeticsState>((set, get) => ({
    equipped: forEachSlot((slot) => {
      try {
        return known(slot, storage.read(storageKey(slot)));
      } catch {
        return DEFAULT_COSMETICS[slot];
      }
    }),
    setEquipped: (equipped) => {
      const next = forEachSlot((slot) => known(slot, equipped[slot]));
      const changed = SLOTS.filter((slot) => next[slot] !== get().equipped[slot]);
      if (changed.length === 0) return;
      set({ equipped: next });
      for (const slot of changed) {
        try {
          storage.write(storageKey(slot), next[slot]);
        } catch {
          // Not saved, but it still counts until the app closes.
        }
      }
    },
  }));
}

function storageKey(slot: CosmeticSlot): string {
  return `solitaireclash.equipped.${slot}`;
}

function forEachSlot(itemFor: (slot: CosmeticSlot) => string): Equipped {
  return Object.fromEntries(SLOTS.map((slot) => [slot, itemFor(slot)])) as Equipped;
}

function known(slot: CosmeticSlot, itemId: unknown): string {
  return typeof itemId === "string" && findCosmetic(itemId)?.slot === slot
    ? itemId
    : DEFAULT_COSMETICS[slot];
}
