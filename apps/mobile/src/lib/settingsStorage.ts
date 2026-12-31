import { Platform, Settings } from "react-native";
import { useStore } from "zustand";
import { createSavedAvatar } from "./avatar";
import { createFirstRun } from "./firstRun";
import { createSettingsStore, type SettingsState, type SettingsStorage } from "./settings";
import { createSoloStats, type SoloStats } from "./soloStats";

/**
 * React Native's own key-value storage (NSUserDefaults). It is iOS only, like v1 of the app. On
 * other platforms settings last until the app closes.
 */
export const phoneStorage: SettingsStorage =
  Platform.OS === "ios"
    ? {
        read: (key) => Settings.get(key),
        write: (key, value) => Settings.set({ [key]: value }),
      }
    : { read: () => undefined, write: () => {} };

export const settingsStore = createSettingsStore(phoneStorage);

export const firstRun = createFirstRun(phoneStorage);

export const savedAvatar = createSavedAvatar(phoneStorage);

export const soloStats = createSoloStats(phoneStorage);

export function useSoloStats(): SoloStats {
  return useStore(soloStats);
}

export function useSettings(): SettingsState {
  return useStore(settingsStore);
}
