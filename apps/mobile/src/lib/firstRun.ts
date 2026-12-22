/** Remembers whether this phone has seen the welcome screen. Pure, like settings.ts. */
import type { SettingsStorage } from "./settings";

const KEY = "solitaireclash.welcomed";

export interface FirstRun {
  /** True until `finish` was called once, also in an earlier run of the app. */
  isFirst(): boolean;
  finish(): void;
}

export function createFirstRun(storage: SettingsStorage): FirstRun {
  let finished = false;
  return {
    isFirst() {
      if (finished) return false;
      try {
        const value = storage.read(KEY);
        // iOS may hand a saved boolean back as a number.
        return value !== true && value !== 1;
      } catch {
        return true;
      }
    },
    finish() {
      finished = true;
      try {
        storage.write(KEY, true);
      } catch {
        // Not saved: the welcome screen comes back the next time the app starts.
      }
    },
  };
}
