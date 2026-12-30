import { type ReactNode, useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { haptic } from "../../lib/haptics";
import { colors, maxScale } from "../../ui/theme";
import { useAnnouncement } from "../how-to-play/screenReader";
import { formatClock } from "../match/format";
import { type ClockState, clockState, secondsLeft, spokenTime } from "./clock";

/** The label says it too, not only the color. All three are about as long, so nothing moves. */
const LABEL: Record<ClockState, string> = {
  normal: "Time left",
  warning: "Last 30 s",
  last: "Last 10 s",
};
const SPOKEN: Record<ClockState, string> = {
  normal: "",
  warning: "Less than 30 seconds left",
  last: "Less than 10 seconds left",
};

interface CountdownClockProps {
  readonly leftMs: number;
  /** False before the start and once the game is over: then it only shows the time. */
  readonly running: boolean;
  /** Below the time. */
  readonly children?: ReactNode;
}

/** The time left. From 30 seconds on it is in the warning color, and the last 10 pulse. */
export function CountdownClock({ leftMs, running, children }: CountdownClockProps) {
  const seconds = secondsLeft(leftMs);
  const state = running ? clockState(seconds) : "normal";
  const beat = state === "last" && seconds > 0 ? seconds : null;
  const scale = useSharedValue(1);
  const pulse = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  useEffect(() => {
    if (beat === null) return;
    haptic("pickup");
    // With Reduce Motion the size stays the same.
    scale.value = withSequence(withTiming(1.2, { duration: 90 }), withTiming(1, { duration: 300 }));
  }, [beat, scale]);
  useAnnouncement(SPOKEN[state], state);

  return (
    <View style={clockStyles.box}>
      <View
        style={styles.time}
        accessible
        accessibilityRole="timer"
        accessibilityLabel={`Time left: ${spokenTime(seconds)}`}
      >
        <Text
          style={[clockStyles.label, state !== "normal" && styles.warning]}
          maxFontSizeMultiplier={maxScale.tight}
        >
          {LABEL[state]}
        </Text>
        <Animated.View style={pulse}>
          <Text
            style={[clockStyles.time, state !== "normal" && styles.warning]}
            maxFontSizeMultiplier={maxScale.tight}
          >
            {formatClock(leftMs, true)}
          </Text>
        </Animated.View>
      </View>
      {children}
    </View>
  );
}

/** For everything that stands in a header like this clock. */
export const clockStyles = StyleSheet.create({
  box: { alignItems: "center", minWidth: 72 },
  label: {
    fontSize: 11,
    fontFamily: "FredokaMedium",
    color: colors.textDim,
    textTransform: "uppercase",
  },
  time: {
    fontSize: 30,
    fontFamily: "FredokaSemiBold",
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
});

const styles = StyleSheet.create({
  time: { alignItems: "center" },
  warning: { color: colors.warning },
});
