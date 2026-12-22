import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeOut, ZoomIn } from "react-native-reanimated";
import { haptic } from "../../lib/haptics.ts";
import { colors } from "../../ui/theme.ts";
import { countdownText } from "./countdown.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/**
 * A large 3-2-1-Go! over the board. It only shows the server's start time. Touches go through, so
 * the first move is not blocked while "Go!" fades.
 */
export function CountdownOverlay({ session }: { session: MatchSession }) {
  const startsAt = useMatchState(session, (state) =>
    state.phase === "playing" ? (state.info?.startsAt ?? null) : null,
  );
  const { serverNow } = session.client;
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    if (startsAt === null) return;
    // Renders only when the text changes, and stops for good once the match is running.
    const update = () => {
      setText(countdownText(serverNow(), startsAt));
      if (serverNow() > startsAt + 1000) clearInterval(timer);
    };
    const timer = setInterval(update, 50);
    update();
    return () => {
      clearInterval(timer);
      setText(null);
    };
  }, [startsAt, serverNow]);

  useEffect(() => {
    if (text !== null) haptic(text === "Go!" ? "foundation" : "draw");
  }, [text]);

  if (text === null) return null;
  return (
    <View style={styles.overlay} pointerEvents="none">
      <Animated.View
        key={text}
        entering={ZoomIn.duration(180)}
        exiting={FadeOut.duration(120)}
        style={styles.disc}
      >
        <Text
          allowFontScaling={false}
          accessibilityLiveRegion="assertive"
          style={[styles.text, text === "Go!" && styles.go]}
        >
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    // Above the board, whose cards raise themselves while they move. Below the result.
    zIndex: 4000,
  },
  disc: {
    // Numbers overlap for a moment while they change.
    position: "absolute",
    width: 168,
    height: 168,
    borderRadius: 84,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.scrim,
    borderWidth: 2,
    borderColor: colors.accent,
  },
  text: {
    color: colors.text,
    fontSize: 92,
    lineHeight: 110,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  go: { color: colors.positive, fontSize: 60 },
});
