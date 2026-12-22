import { Platform, Settings } from "react-native";
import type { SettingsStorage } from "./settings";
import { createTimeLimitStats } from "./timeLimitStats";

/** The same storage as in settingsStorage.ts, which keeps its own to itself. */
const phoneStorage: SettingsStorage =
  Platform.OS === "ios"
    ? {
        read: (key) => Settings.get(key),
        write: (key, value) => Settings.set({ [key]: value }),
      }
    : { read: () => undefined, write: () => {} };

export const timeLimitStats = createTimeLimitStats(phoneStorage);
