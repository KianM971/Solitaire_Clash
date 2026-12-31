import { isCleared, type MatchFormat } from "@solitaire-clash/shared";
import { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { giveFeedback } from "../../lib/feedback.ts";
import { colors, maxScale, radius, type } from "../../ui/theme.ts";
import { INVALID_FEEDBACK } from "../board/feedback.ts";
import { useAnnouncement } from "../how-to-play/screenReader.ts";
import { formatClock, otherFormatText, REJECTION_TEXT } from "./format.ts";
import { type MatchSession, useMatchState, useOwnNow, useServerNow } from "./useMatch.ts";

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

/**
 * One player is done but the other can still win: a countdown once the opponent has cleared the
 * deal, or that we are waiting for the opponent. Only display: the server ends the match.
 *
 * It sits in the bottom bar, which is always there: a banner that comes and goes would resize the
 * board and disturb cards that are moving.
 */
export function PlayOnBanner({ session }: { session: MatchSession }) {
  const phase = useMatchState(session, (state) => state.phase);
  const finished = useMatchState(session, (state) => state.finished);
  const cleared = useMatchState(
    session,
    ({ game }) => game !== null && isCleared(game.history.state),
  );
  const clearedAt = useMatchState(
    session,
    (state) => state.progress.find((entry) => entry.clearedAt !== null)?.clearedAt ?? null,
  );
  const ownNow = useOwnNow(session);
  if (phase !== "playing") return null;

  let text: string | null = null;
  if (cleared) text = "You cleared the deal! Waiting for the result…";
  else if (finished) text = "Your game is over. Waiting for the result…";
  else if (clearedAt !== null) {
    text = `Opponent cleared! ${formatClock(clearedAt - ownNow, true)} left to be faster.`;
  }
  if (text === null) return null;
  return (
    <View style={[styles.playOn, clearedAt !== null && !cleared && styles.urgent]}>
      <Text
        style={styles.bannerText}
        numberOfLines={2}
        maxFontSizeMultiplier={maxScale.tight}
        adjustsFontSizeToFit
      >
        {text}
      </Text>
    </View>
  );
}

/** A short notice each time the server rejects a move. The board itself slides back. */
export function RejectionNotice({ session }: { session: MatchSession }) {
  const rejection = useMatchState(session, (state) => state.lastRejection);
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (rejection === null) return;
    giveFeedback(INVALID_FEEDBACK);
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

const FORMAT_NOTICE_MS = 7000;

/** For the host, during the countdown and the first seconds: the server plays another format. */
export function OtherFormatNotice({
  session,
  chosen,
}: {
  session: MatchSession;
  chosen: MatchFormat;
}) {
  const info = useMatchState(session, (state) => state.info);
  const now = useServerNow(session, 500);
  const text = info === null ? null : otherFormatText(chosen, info.format);
  useAnnouncement(text ?? "", "format");
  if (info === null || text === null || now > info.startsAt + FORMAT_NOTICE_MS) return null;
  return (
    <View style={[styles.notice, styles.format]} pointerEvents="none">
      <Text style={[styles.bannerText, styles.formatText]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: colors.warning, paddingVertical: 6, paddingHorizontal: 12 },
  playOn: {
    flex: 1,
    height: 48,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: radius.medium,
    backgroundColor: colors.warning,
  },
  urgent: { backgroundColor: colors.opponent },
  bannerText: {
    color: colors.onBright,
    fontWeight: "500",
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  notice: {
    position: "absolute",
    alignSelf: "center",
    bottom: 120,
    // Above the board, whose cards raise themselves while they move.
    zIndex: 4000,
    backgroundColor: colors.surfaceRaised,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.medium,
  },
  noticeText: { color: colors.text },
  // Above the versus screen of the countdown too.
  format: { zIndex: 4500, maxWidth: 340, marginHorizontal: 16, backgroundColor: colors.warning },
  formatText: { ...type.body },
});
