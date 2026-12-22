import { type ComponentRef, type ReactNode, useEffect, useRef } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from "react-native";
import { giveFeedback } from "../../lib/feedback.ts";
import { colors, maxScale, radius, type } from "../../ui/theme.ts";
import { OUTCOME_TITLE } from "./format.ts";
import type { MatchOutcome } from "./matchStore.ts";

/** A verdict over the board. Mount a new one for each verdict: it plays the sound and takes the focus. */
export function ResultPanel({
  outcome,
  subject,
  reason,
  children,
  below,
}: {
  outcome: MatchOutcome;
  /** What was won or lost, if it is not the whole match. */
  subject?: string;
  reason: string;
  children: ReactNode;
  /** Under the card. */
  below?: ReactNode;
}) {
  const title = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (outcome === "win") giveFeedback({ sounds: ["win"], haptic: "win" });
    // The board that had VoiceOver's focus is covered.
    if (title.current !== null) AccessibilityInfo.sendAccessibilityEvent(title.current, "focus");
  }, [outcome]);
  return (
    // Scrolls only if it does not fit, for example with very large text.
    <ScrollView
      style={styles.backdrop}
      contentContainerStyle={styles.center}
      alwaysBounceVertical={false}
    >
      <View style={styles.content} accessibilityViewIsModal>
        <View style={styles.card}>
          <View style={styles.heading}>
            {subject !== undefined && (
              <Text style={styles.subject} maxFontSizeMultiplier={maxScale.label}>
                {subject}
              </Text>
            )}
            <Text
              ref={title}
              style={[styles.title, styles[outcome]]}
              maxFontSizeMultiplier={maxScale.large}
              accessibilityRole="header"
              accessibilityLabel={
                subject === undefined ? undefined : `${subject}: ${OUTCOME_TITLE[outcome]}`
              }
            >
              {OUTCOME_TITLE[outcome]}
            </Text>
          </View>
          <Text style={styles.reason}>{reason}</Text>
          {children}
        </View>
        {below}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
    // Above the board, whose cards raise themselves while they move.
    zIndex: 5000,
  },
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { width: "100%", maxWidth: 380, gap: 12 },
  card: {
    backgroundColor: colors.sheet,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.large,
    padding: 24,
    gap: 14,
    alignItems: "center",
  },
  heading: { alignItems: "center" },
  subject: { ...type.heading, color: colors.textDim, textAlign: "center" },
  title: { ...type.display, textAlign: "center" },
  win: { color: colors.positive },
  loss: { color: colors.negative },
  draw: { color: colors.text },
  aborted: { color: colors.text },
  // As wide as the card, so that a long name breaks instead of sticking out.
  reason: { alignSelf: "stretch", fontSize: 15, color: colors.textDim, textAlign: "center" },
});
