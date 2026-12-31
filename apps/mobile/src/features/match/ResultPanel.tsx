import { type ComponentRef, type ReactNode, useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { FadeInDown, ZoomIn } from "react-native-reanimated";
import { giveFeedback } from "../../lib/feedback.ts";
import { colors, maxScale, radius, type } from "../../ui/theme.ts";
import type { MatchOutcome } from "./matchStore.ts";

/** On a phone this low the king of a series makes room, so that less has to scroll. */
const LOW_SCREEN = 700;
/** Height to width of rays.png. */
const RAYS_RATIO = 940 / 780;

/** A verdict over the board. Mount a new one for each verdict: it plays the sound and takes the focus. */
export function ResultPanel({
  outcome,
  title,
  spokenTitle,
  score,
  reason,
  children,
}: {
  outcome: MatchOutcome;
  title: string;
  spokenTitle?: string;
  /** Of a series, under the title. */
  score?: ReactNode;
  reason: string;
  /** Below the king: first the card, which he stands behind. */
  children: ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (outcome === "win") giveFeedback({ sounds: ["win"], haptic: "win" });
    // The board that had VoiceOver's focus is covered.
    if (heading.current !== null) {
      AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
    }
  }, [outcome]);
  return (
    // Scrolls only if it does not fit, for example with very large text.
    <ScrollView
      style={[styles.backdrop, outcome === "win" && styles.victory]}
      contentContainerStyle={styles.center}
      alwaysBounceVertical={false}
    >
      {outcome === "win" && (
        <Image
          source={require("../../../assets/club/rays.png")}
          style={[styles.rays, { width, height: width * RAYS_RATIO }]}
        />
      )}
      <View style={styles.content} accessibilityViewIsModal>
        <Text
          ref={heading}
          style={[styles.title, styles[outcome]]}
          maxFontSizeMultiplier={maxScale.large}
          accessibilityRole="header"
          accessibilityLabel={spokenTitle}
        >
          {title}
        </Text>
        {score}
        <Text style={styles.reason}>{reason}</Text>
        <Animated.Image
          entering={ZoomIn.duration(450)}
          resizeMode="contain"
          source={
            outcome === "win"
              ? require("../../../assets/club/cool.png")
              : outcome === "loss"
                ? require("../../../assets/club/sad.png")
                : require("../../../assets/club/hearts.png")
          }
          style={[styles.king, score !== undefined && height < LOW_SCREEN && styles.smallKing]}
        />
        {children}
      </View>
    </ScrollView>
  );
}

/** The light card on a result. */
export function ResultCard({ children }: { children: ReactNode }) {
  return (
    <Animated.View entering={FadeInDown.duration(320)} style={styles.card}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.background,
    backgroundImage: "radial-gradient(ellipse at 50% 32%,#692935,#140e10 75%)",
    // Above the board, whose cards raise themselves while they move.
    zIndex: 5000,
  },
  victory: {
    backgroundColor: "#e8ba64",
    backgroundImage: "radial-gradient(ellipse at 50% 32%,#f8e0ac,#e8ba64 48%,#c9963f)",
  },
  /** From edge to edge, so that they do not end in the middle of the screen. */
  rays: { position: "absolute", top: 0, left: 0 },
  king: { width: "100%", height: 196, marginBottom: -30 },
  smallKing: { height: 118, marginBottom: -24 },
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { width: "100%", maxWidth: 380, gap: 12 },
  card: {
    backgroundColor: colors.primary,
    boxShadow: "0 5px #c9ae8c,0 12px 20px #0004",
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.large,
    padding: 16,
    gap: 10,
    alignItems: "center",
  },
  title: { ...type.display, textAlign: "center" },
  win: {
    color: "#b82c3b",
    textShadowColor: "#f9e8d4",
    textShadowRadius: 1,
    textShadowOffset: { width: 0, height: 4 },
  },
  loss: { color: colors.text },
  draw: { color: colors.text },
  aborted: { color: colors.text },
  reason: {
    ...type.body,
    backgroundColor: colors.background,
    padding: 10,
    borderRadius: 15,
    overflow: "hidden",
    color: colors.text,
    textAlign: "center",
  },
});
