/**
 * The player's settings on this phone. No native imports, so it can be tested: the storage is
 * passed in (see settingsStorage.ts).
 */
import { createStore, type StoreApi } from "zustand/vanilla";

export interface Settings {
  readonly sound: boolean;
  readonly haptics: boolean;
}

export type SettingName = keyof Settings;

export interface SettingsStorage {
  read(key: string): unknown;
  write(key: string, value: boolean | string): void;
}

export interface SettingsState extends Settings {
  readonly change: (name: SettingName, value: boolean) => void;
}

export function createSettingsStore(storage: SettingsStorage): StoreApi<SettingsState> {
  return createStore<SettingsState>((set) => ({
    sound: readSetting(storage, "sound"),
    haptics: readSetting(storage, "haptics"),
    change: (name, value) => {
      set({ [name]: value });
      try {
        storage.write(storageKey(name), value);
      } catch {
        // Not saved, but it still counts until the app closes.
      }
    },
  }));
}

/** With a prefix, because all projects opened in Expo Go share one storage. */
function storageKey(name: SettingName): string {
  return `solitaireclash.settings.${name}`;
}

/** Everything is on until the player turns it off. */
function readSetting(storage: SettingsStorage, name: SettingName): boolean {
  try {
    const value = storage.read(storageKey(name));
    // iOS may hand a saved boolean back as a number.
    return value !== false && value !== 0;
  } catch {
    return true;
  }
}
