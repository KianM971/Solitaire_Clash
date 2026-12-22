import { type ComponentRef, useEffect, useRef } from "react";
import { AccessibilityInfo, StyleSheet, Text, View } from "react-native";
import { hasPublicQueue } from "../../net/connect";
import { Button } from "../../ui/Button";
import { colors, MAX_CONTENT_WIDTH, maxScale, space, type } from "../../ui/theme";
import { ModeButton } from "./ModeButton";

interface OpponentChoiceProps {
  /** The name of the mode. */
  readonly title: string;
  readonly onFriend: () => void;
  readonly onFindMatch: () => void;
  readonly onBack: () => void;
}

/** Who to play against. Takes the place of the chips once a mode is chosen. */
export function OpponentChoice({ title, onFriend, onFindMatch, onBack }: OpponentChoiceProps) {
  const canFindMatch = hasPublicQueue();
  // The chip that had VoiceOver's focus is gone.
  const heading = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
  }, []);
  return (
    <View style={styles.choice} onAccessibilityEscape={onBack}>
      <Text
        ref={heading}
        style={styles.title}
        maxFontSizeMultiplier={maxScale.large}
        accessibilityRole="header"
      >
        {title}
      </Text>
      <ModeButton
        title="Play a friend"
        detail="Send an invite or enter a code"
        primary
        onPress={onFriend}
      />
      <ModeButton
        title="Find a match"
        detail={canFindMatch ? "Race someone new" : "Not on this server yet"}
        disabled={!canFindMatch}
        onPress={onFindMatch}
      />
      <Button label="Back" kind="plain" onPress={onBack} />
    </View>
  );
}

const styles = StyleSheet.create({
  choice: {
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    gap: 10,
    paddingHorizontal: space.side,
  },
  title: { ...type.title, color: colors.text, textAlign: "center", marginBottom: 6 },
});
