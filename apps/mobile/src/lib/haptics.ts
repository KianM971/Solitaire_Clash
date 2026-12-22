import * as Haptics from "expo-haptics";
import type { HapticName } from "./feedbackNames";
import { settingsStore } from "./settingsStorage";

export type { HapticName } from "./feedbackNames";

/** Does nothing if the player turned vibration off. Fire and forget: a haptic must never delay or break a move. */
export function haptic(name: HapticName): void {
  if (!settingsStore.getState().haptics) return;
  run(name).catch(() => {
    // No haptic engine (simulator, old device) or haptics turned off: nothing to do.
  });
}

function run(name: HapticName): Promise<void> {
  switch (name) {
    case "pickup":
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    case "place":
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
    case "foundation":
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    case "draw":
    case "undo":
      return Haptics.selectionAsync();
    case "invalid":
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    case "win":
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }
}
