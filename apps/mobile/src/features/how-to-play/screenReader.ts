import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** Reads `text` aloud whenever `key` changes, after what VoiceOver is saying already. */
export function useAnnouncement(text: string, key: string | number): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the same text may have to be read again.
  useEffect(() => {
    // Missing in a browser, where we only look at the screens.
    if (text !== "") AccessibilityInfo.announceForAccessibilityWithOptions?.(text, { queue: true });
  }, [text, key]);
}

export function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setOn);
    const listener = AccessibilityInfo.addEventListener("screenReaderChanged", setOn);
    return () => listener.remove();
  }, []);
  return on;
}
