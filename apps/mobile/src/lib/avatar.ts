/** Remembers the player's avatar on this phone. Pure, like settings.ts. */
import type { SettingsStorage } from "./settings";

const KEY = "solitaireclash.avatar";

export interface SavedAvatar {
  /** The saved one, or `first` if nothing was saved or this version no longer has it. */
  find<T extends { readonly id: string }>(portraits: readonly T[], first: T): T;
  save(id: string): void;
}

export function createSavedAvatar(storage: SettingsStorage): SavedAvatar {
  return {
    find(portraits, first) {
      try {
        const id = storage.read(KEY);
        return portraits.find((portrait) => portrait.id === id) ?? first;
      } catch {
        return first;
      }
    },
    save(id) {
      try {
        storage.write(KEY, id);
      } catch {
        // Not saved, but it still counts until the app closes.
      }
    },
  };
}
