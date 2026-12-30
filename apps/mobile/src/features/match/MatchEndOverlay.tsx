import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, { FadeInDown, ZoomIn } from "react-native-reanimated";
import { giveFeedback } from "../../lib/feedback.ts";
import { Button } from "../../ui/Button.tsx";
import { colors, maxScale, radius, type } from "../../ui/theme.ts";
import { RatingResult } from "../rating/RatingResult.tsx";
import { endReasonText, OUTCOME_TITLE, standingRows } from "./format.ts";
import { MatchReward } from "./MatchReward.tsx";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** The server's verdict and reward. Everything here is shown as the server sent it. */
export function MatchEndOverlay({
  session,
  onDone,
}: {
  session: MatchSession;
  onDone: () => void;
}) {
  const result = useMatchState(session, (state) => state.result);
  const outcome = useMatchState(session, (state) => state.outcome);
  const info = useMatchState(session, (state) => state.info);
  const rewards = useMatchState(session, (state) => state.rewards);
  const [details, setDetails] = useState(false);
  const title = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (outcome === "win") giveFeedback({ sounds: ["win"], haptic: "win" });
    // The board that had VoiceOver's focus is covered.
    if (outcome !== null && title.current !== null) {
      AccessibilityInfo.sendAccessibilityEvent(title.current, "focus");
    }
  }, [outcome]);
  if (result === null || outcome === null || info === null) return null;

  const you = info.you.playerId;
  const opponentName = info.opponents[0]?.displayName ?? "Your opponent";
  // A ghost race runs on the phone, so no server paid what its economyEvent says.
  const changes = info.opponents.some(({ isGhost }) => isGhost)
    ? []
    : rewards.flatMap((reward) => reward.changes);
  const rows = standingRows(result, you, info.startsAt);
  return (
    // Scrolls only if it does not fit, for example with very large text.
    <ScrollView
      style={[styles.backdrop, outcome === "win" && styles.victory]}
      contentContainerStyle={styles.center}
      alwaysBounceVertical={false}
    >
      <View style={styles.content} accessibilityViewIsModal>
        {outcome === "win" && (
          <Image source={require("../../../assets/club/rays.png")} style={styles.rays} />
        )}
        <Text
          ref={title}
          style={[styles.title, styles[outcome]]}
          maxFontSizeMultiplier={maxScale.large}
          accessibilityRole="header"
        >
          {outcome === "win"
            ? "You won!"
            : outcome === "loss"
              ? "So close!"
              : OUTCOME_TITLE[outcome]}
        </Text>
        <Text style={styles.reason}>{endReasonText(result, you, opponentName)}</Text>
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
          style={styles.king}
        />
        <Animated.View entering={FadeInDown.duration(320)} style={styles.card}>
          {rows.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Match details"
              accessibilityState={{ expanded: details }}
              onPress={() => setDetails(!details)}
              style={styles.scores}
            >
              {result.standings.map((entry) => (
                <View key={entry.playerId} style={styles.score}>
                  <Image
                    source={
                      entry.playerId === you
                        ? require("../../../assets/club/avatar.png")
                        : require("../../../assets/club/rival.png")
                    }
                    style={styles.face}
                  />
                  <View style={{ flexShrink: 1 }}>
                    <Text style={styles.scoreName} numberOfLines={1}>
                      {entry.playerId === you ? "You" : opponentName}
                    </Text>
                    <Text style={styles.number}>{entry.foundationCount}</Text>
                  </View>
                </View>
              ))}
            </Pressable>
          )}
          {details && rows.length > 0 && (
            <View style={styles.table}>
              <View style={styles.row}>
                <Text style={styles.label} />
                <Text style={[styles.value, styles.you]} maxFontSizeMultiplier={maxScale.tight}>
                  You
                </Text>
                <Text
                  style={[styles.value, styles.opponent]}
                  maxFontSizeMultiplier={maxScale.tight}
                  numberOfLines={1}
                >
                  {opponentName}
                </Text>
              </View>
              {rows.map((row) => (
                <View
                  key={row.label}
                  style={styles.row}
                  accessible
                  accessibilityLabel={`${row.label}: you ${row.you}, ${opponentName} ${row.opponent}`}
                >
                  <Text style={styles.label} maxFontSizeMultiplier={maxScale.tight}>
                    {row.label}
                  </Text>
                  <Text style={styles.value} maxFontSizeMultiplier={maxScale.tight}>
                    {row.you}
                  </Text>
                  <Text style={styles.value} maxFontSizeMultiplier={maxScale.tight}>
                    {row.opponent}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </Animated.View>
        {result.rating && (
          <View style={styles.rating}>
            <RatingResult rating={result.rating} />
          </View>
        )}
        <MatchReward changes={changes} />
        <Button label="Back to home" kind="primary" onPress={onDone} />
      </View>
    </ScrollView>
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
  rays: { position: "absolute", width: "100%", height: 410, top: 0 },
  king: { width: "100%", height: 196, marginBottom: -30 },
  scores: { flexDirection: "row", alignSelf: "stretch", gap: 12 },
  score: { flex: 1, flexDirection: "row", alignItems: "center", gap: 9 },
  face: { width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: "#a87a3c" },
  scoreName: { ...type.body, color: "#291c24" },
  number: { ...type.title, fontSize: 30, color: "#21191a" },
  rating: { backgroundColor: colors.surface, padding: 12, borderRadius: 18 },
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
  table: { alignSelf: "stretch", gap: 8, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { flex: 1.4, ...type.small, color: "#67413c" },
  value: {
    flex: 1,
    ...type.body,
    color: "#291c24",
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  you: { color: "#8c4c0a", fontFamily: "FredokaBold" },
  opponent: { color: "#135869", fontFamily: "FredokaBold" },
});
