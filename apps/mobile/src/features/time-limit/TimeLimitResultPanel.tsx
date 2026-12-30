import { type ComponentRef, useEffect, useRef } from "react";
import { AccessibilityInfo, Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../../ui/Button";
import { colors, maxScale, radius, type } from "../../ui/theme";
import { resultInWords, resultValue } from "./resultText";
import type { TimeLimitEnding } from "./useTimeLimitGame";

interface TimeLimitResultPanelProps {
  readonly ending: TimeLimitEnding;
  readonly onPlayAgain: () => void;
  readonly onDone: () => void;
}

/** How a 2-minute game alone ended. */
export function TimeLimitResultPanel({ ending, onPlayAgain, onDone }: TimeLimitResultPanelProps) {
  const { result, isBest, bestBefore } = ending;
  const insets = useSafeAreaInsets();
  // The board that had VoiceOver's focus is covered.
  const heading = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
  }, []);
  return (
    // Scrolls only if it does not fit, for example with very large text.
    <ScrollView
      style={styles.backdrop}
      contentContainerStyle={[
        styles.center,
        { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
      ]}
      alwaysBounceVertical={false}
    >
      <View style={styles.card} accessibilityViewIsModal>
        <Text
          ref={heading}
          style={[styles.title, result.cleared && styles.positive]}
          maxFontSizeMultiplier={maxScale.large}
          accessibilityRole="header"
        >
          {result.cleared ? "Cleared!" : "Time's up"}
        </Text>
        <Image
          resizeMode="contain"
          style={{ width: 136, height: 144 }}
          source={
            result.cleared
              ? require("../../../assets/club/cool.png")
              : require("../../../assets/club/sad.png")
          }
        />
        <View style={styles.result} accessible>
          <Text
            style={styles.value}
            maxFontSizeMultiplier={maxScale.tight}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {resultValue(result)}
          </Text>
          <Text style={styles.detail}>
            {result.cleared ? "Your time" : "Cards on the foundations"}
          </Text>
        </View>
        {isBest && (
          <Text style={[styles.best, styles.positive]} maxFontSizeMultiplier={maxScale.label}>
            New best!
          </Text>
        )}
        {bestBefore !== null && (
          <Text style={styles.best}>
            {isBest ? "Before" : "Your best"}: {resultInWords(bestBefore)}
          </Text>
        )}
        <Text style={styles.detail}>Solo games give no coins.</Text>
        <View style={styles.buttons}>
          <Button label="Play again" kind="primary" onPress={onPlayAgain} />
          <Button label="Done" onPress={onDone} />
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.background,
    backgroundImage: "radial-gradient(ellipse at 50% 25%, #943141,#140e10)",
    // Above the board, whose cards raise themselves while they move.
    zIndex: 5000,
  },
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  card: {
    backgroundColor: "#123e39",
    boxShadow: "0 5px #9f6b3f",
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.large,
    padding: 24,
    gap: 14,
    alignItems: "center",
    width: "100%",
    maxWidth: 380,
  },
  title: { ...type.display, color: colors.text, textAlign: "center" },
  result: { alignItems: "center", gap: 2 },
  value: {
    ...type.display,
    color: colors.text,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  positive: { color: colors.positive },
  best: { ...type.heading, color: colors.text, textAlign: "center" },
  detail: { ...type.body, color: colors.textDim, textAlign: "center" },
  buttons: { alignSelf: "stretch", gap: 10, marginTop: 4 },
});
