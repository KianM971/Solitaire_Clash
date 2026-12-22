import type { MatchEndMessage, Tier } from "@solitaire-clash/shared";
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";
import { haptic } from "../../lib/haptics.ts";
import { colors, maxScale, type } from "../../ui/theme.ts";
import { celebrationColor } from "./art.ts";
import { ratingChange, ratingChangeText } from "./ratingChange.ts";
import { TierBadge } from "./TierBadge.tsx";

/** The player's rank after a rated match, as the server sent it. Nothing in unrated matches. */
export function RatingResult({ rating }: { rating: MatchEndMessage["rating"] }) {
  const change = ratingChange(rating);
  if (change === null) return null;
  const { title, detail, spokenDetail } = ratingChangeText(change);
  return (
    <View style={styles.result} accessible accessibilityLabel={`${title}. ${spokenDetail}`}>
      {change.kind === "up" ? (
        <PromotedBadge tier={change.tier} />
      ) : (
        change.kind !== "placement" && <TierBadge tier={change.tier} size={BADGE} />
      )}
      <Text style={styles.title} maxFontSizeMultiplier={maxScale.large}>
        {title}
      </Text>
      <Text style={styles.detail} maxFontSizeMultiplier={maxScale.label}>
        {detail}
      </Text>
    </View>
  );
}

const BADGE = 48;
/** After the result's own sound and vibration have started, so the two do not run into each other. */
const CELEBRATION_DELAY_MS = 700;

/** The new badge pops in and sends out a ring. With Reduce Motion it only fades in. */
function PromotedBadge({ tier }: { tier: Tier }) {
  const reduceMotion = useReducedMotion();
  const ring = useSharedValue(0);
  useEffect(() => {
    if (!reduceMotion) {
      const timing = { duration: 700, easing: Easing.out(Easing.quad) };
      ring.value = withDelay(CELEBRATION_DELAY_MS, withTiming(1, timing));
    }
    const timer = setTimeout(() => haptic("foundation"), CELEBRATION_DELAY_MS);
    return () => clearTimeout(timer);
  }, [reduceMotion, ring]);
  const ringStyle = useAnimatedStyle(() => ({
    opacity: ring.value === 0 ? 0 : 1 - ring.value,
    transform: [{ scale: 0.8 + ring.value }],
  }));
  return (
    <View>
      <Animated.View style={[styles.ring, ringStyle]} pointerEvents="none" />
      <Animated.View
        entering={
          reduceMotion
            ? FadeIn.duration(200).reduceMotion(ReduceMotion.Never)
            : ZoomIn.delay(CELEBRATION_DELAY_MS)
                .duration(320)
                .easing(Easing.out(Easing.back(2)))
        }
      >
        <TierBadge tier={tier} size={BADGE} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  result: { alignSelf: "stretch", alignItems: "center", gap: 4 },
  ring: {
    ...StyleSheet.absoluteFill,
    borderWidth: 2,
    borderRadius: BADGE / 2,
    borderColor: celebrationColor,
  },
  title: { ...type.heading, color: colors.text, textAlign: "center", marginTop: 4 },
  detail: {
    ...type.body,
    color: colors.textDim,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
});
