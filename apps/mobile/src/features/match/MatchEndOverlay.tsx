import { Pressable, StyleSheet, Text, View } from "react-native";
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
  if (result === null || outcome === null) return null;

  const rating = result.rating;
  const change = rating === null ? 0 : rating.after - rating.before;
  return (
    <View style={styles.backdrop}>
      <View style={styles.card} accessibilityViewIsModal>
        <Text style={[styles.title, styles[outcome]]}>{OUTCOME_TITLE[outcome]}</Text>
        <Text style={styles.reason}>{endReasonText(result.reason, outcome)}</Text>
        {rating !== null && (
          <Text style={styles.rating}>
            Rating {rating.before} → {rating.after} ({change >= 0 ? "+" : ""}
            {change})
          </Text>
        )}
        <Pressable style={styles.button} onPress={onDone} accessibilityRole="button">
          <Text style={styles.buttonText}>Done</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 24,
    gap: 10,
    alignItems: "center",
    width: "100%",
    maxWidth: 360,
  },
  title: { fontSize: 28, fontWeight: "800" },
  win: { color: "#1f8a4c" },
  loss: { color: "#c62828" },
  draw: { color: "#555" },
  reason: { fontSize: 15, color: "#333", textAlign: "center" },
  rating: { fontSize: 15, fontWeight: "600", color: "#1b1b1b" },
  button: {
    marginTop: 8,
    backgroundColor: "#1f6b45",
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 24,
  },
  buttonText: { color: "#fff", fontWeight: "700", fontSize: 16 },
});
