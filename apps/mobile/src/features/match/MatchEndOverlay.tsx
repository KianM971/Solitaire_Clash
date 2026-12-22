import { type ComponentRef, useEffect, useRef } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from "react-native";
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
      style={styles.backdrop}
      contentContainerStyle={styles.center}
      alwaysBounceVertical={false}
    >
      <View style={styles.content} accessibilityViewIsModal>
        <View style={styles.card}>
          <Text
            ref={title}
            style={[styles.title, styles[outcome]]}
            maxFontSizeMultiplier={maxScale.large}
            accessibilityRole="header"
          >
            {OUTCOME_TITLE[outcome]}
          </Text>
          <Text style={styles.reason}>{endReasonText(result, you, opponentName)}</Text>
          {rows.length > 0 && (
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
          <RatingResult rating={result.rating} />
          <Button label="Done" kind="primary" onPress={onDone} />
        </View>
        <MatchReward changes={changes} />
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
  title: { ...type.display, textAlign: "center" },
  win: { color: colors.positive },
  loss: { color: colors.negative },
  draw: { color: colors.text },
  aborted: { color: colors.text },
  reason: { fontSize: 15, color: colors.textDim, textAlign: "center" },
  table: { alignSelf: "stretch", gap: 8, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { flex: 1.4, fontSize: 14, color: colors.textDim },
  value: {
    flex: 1,
    fontSize: 15,
    fontWeight: "500",
    color: colors.text,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  you: { color: colors.accent },
  opponent: { color: colors.opponent },
});
