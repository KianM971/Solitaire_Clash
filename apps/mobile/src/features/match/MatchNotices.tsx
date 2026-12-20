import { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { REJECTION_TEXT } from "./format.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** Shown while the connection is down and until the reconnect snapshot has arrived. */
export function ReconnectBanner({ session }: { session: MatchSession }) {
  const connection = useMatchState(session, (state) => state.connection);
  const restoring = useMatchState(session, (state) => state.restoring);
  const phase = useMatchState(session, (state) => state.phase);

  let text: string | null = null;
  if (connection === "reconnecting") text = "Connection lost. Reconnecting…";
  else if (connection === "closed" && phase !== "ended") text = "Disconnected from the match.";
  else if (restoring) text = "Reconnected. Restoring the match…";
  if (text === null) return null;

  return (
    <View style={styles.banner} accessibilityLiveRegion="polite">
      <Text style={styles.bannerText}>{text}</Text>
    </View>
  );
}

/** A short notice each time the server rejects a move. The board itself slides back. */
export function RejectionNotice({ session }: { session: MatchSession }) {
  const rejection = useMatchState(session, (state) => state.lastRejection);
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (rejection === null) return;
    opacity.setValue(1);
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: 600,
      delay: 1400,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [rejection, opacity]);

  if (rejection === null) return null;
  return (
    <Animated.View style={[styles.notice, { opacity }]} pointerEvents="none">
      <Text style={styles.noticeText}>{REJECTION_TEXT[rejection.reason]}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: "#f5c542", paddingVertical: 6, paddingHorizontal: 12 },
  bannerText: { color: "#1b1b1b", fontWeight: "600", textAlign: "center" },
  notice: {
    position: "absolute",
    alignSelf: "center",
    bottom: 120,
    backgroundColor: "rgba(20,20,20,0.85)",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  noticeText: { color: "#fff" },
});
