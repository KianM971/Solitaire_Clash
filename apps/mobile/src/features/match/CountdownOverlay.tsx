import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeOut, ZoomIn } from "react-native-reanimated";
import { haptic } from "../../lib/haptics.ts";
import { colors, maxScale, radius, type } from "../../ui/theme.ts";
import { countdownText } from "./countdown.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** The countdown before a match, from the server's start time. */
export function CountdownOverlay({
  session,
  caption,
}: {
  session: MatchSession;
  /** What is about to start. */
  caption?: string;
}) {
  const startsAt = useMatchState(session, (state) =>
    state.phase === "playing" ? (state.info?.startsAt ?? null) : null,
  );
  return <Countdown startsAt={startsAt} now={session.client.serverNow} caption={caption} />;
}

interface CountdownProps {
  /** Null shows nothing. */
  readonly startsAt: number | null;
  /** The clock that `startsAt` belongs to. */
  readonly now: () => number;
  readonly caption?: string;
}

/**
 * A large 3-2-1-Go! over the board. Touches go through, so the first move is not blocked while
 * "Go!" fades.
 */
export function Countdown({ startsAt, now, caption }: CountdownProps) {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    if (startsAt === null) return;
    // Renders only when the text changes, and stops for good once the match is running.
    const update = () => {
      setText(countdownText(now(), startsAt));
      if (now() > startsAt + 1000) clearInterval(timer);
    };
    const timer = setInterval(update, 50);
    update();
    return () => {
      clearInterval(timer);
      setText(null);
    };
  }, [startsAt, now]);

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
      {caption !== undefined && (
        <Text style={styles.caption} maxFontSizeMultiplier={maxScale.large}>
          {caption}
        </Text>
      )}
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
    borderColor: colors.line,
  },
  /** Below the disc, whose middle is the middle of the overlay. */
  caption: {
    ...type.heading,
    marginTop: 240,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.medium,
    overflow: "hidden",
    color: colors.text,
    backgroundColor: colors.scrim,
    textAlign: "center",
  },
  text: {
    color: colors.text,
    fontSize: 92,
    lineHeight: 110,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  go: { color: colors.positive, fontSize: 60 },
});
