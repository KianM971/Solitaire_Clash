import type { MatchEndMessage } from "@solitaire-clash/shared";
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { giveFeedback } from "../../lib/feedback.ts";
import { Button } from "../../ui/Button.tsx";
import { colors, radius } from "../../ui/theme.ts";
import { endReasonText, OUTCOME_TITLE } from "./format.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** The server's verdict. Everything here comes from matchEnd as sent. */
export function MatchEndOverlay({
  session,
  onDone,
}: {
  session: MatchSession;
  onDone: () => void;
}) {
  const result = useMatchState(session, (state) => state.result);
  const outcome = useMatchState(session, (state) => state.outcome);
  useEffect(() => {
    if (outcome === "win") giveFeedback({ sounds: ["win"], haptic: "win" });
  }, [outcome]);
  if (result === null || outcome === null) return null;

  const rating = result.rating;
  return (
    <View style={styles.backdrop}>
      <View style={styles.card} accessibilityViewIsModal>
        <Text style={[styles.title, styles[outcome]]}>{OUTCOME_TITLE[outcome]}</Text>
        <Text style={styles.reason}>{endReasonText(result.reason, outcome)}</Text>
        {rating !== null && <Text style={styles.rating}>{ratingText(rating)}</Text>}
        <Button label="Done" kind="primary" onPress={onDone} />
      </View>
    </View>
  );
}

function ratingText({
  before,
  after,
  placementMatchesLeft,
}: NonNullable<MatchEndMessage["rating"]>): string {
  if (after === null) return `Placement matches left: ${placementMatchesLeft}`;
  if (before === null) return `Your rating: ${after}`;
  const change = after - before;
  return `Rating ${before} → ${after} (${change >= 0 ? "+" : ""}${change})`;
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    // Above the board, whose cards raise themselves while they move.
    zIndex: 5000,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.large,
    padding: 24,
    gap: 10,
    alignItems: "center",
    width: "100%",
    maxWidth: 360,
  },
  title: { fontSize: 28, fontWeight: "800" },
  win: { color: colors.positive },
  loss: { color: colors.negative },
  draw: { color: colors.text },
  aborted: { color: colors.text },
  reason: { fontSize: 15, color: colors.textDim, textAlign: "center" },
  rating: { fontSize: 15, fontWeight: "600", color: colors.text },
});
