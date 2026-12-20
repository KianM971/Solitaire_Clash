import { DECK_SIZE } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import { OpponentBoardShape } from "./OpponentBoardShape.tsx";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** The opponent's name and live progress. Never shows card identities (CLAUDE.md §6). */
export function OpponentPanel({ session }: { session: MatchSession }) {
  const opponent = useMatchState(session, (state) => state.info?.opponents[0] ?? null);
  const progress = useMatchState(session, (state) =>
    opponent === null
      ? null
      : (state.progress.find((entry) => entry.playerId === opponent.playerId) ?? null),
  );
  if (opponent === null) return null;

  const foundation = progress?.board.foundationCount ?? 0;
  const connected = progress?.connected ?? true;
  return (
    <View style={styles.panel}>
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {opponent.displayName}
          </Text>
          {opponent.isGhost && (
            <Text style={styles.ghost} accessibilityLabel="Ghost: a replay of an earlier game">
              GHOST · replay
            </Text>
          )}
        </View>
        <Text style={styles.meta}>
          {[opponent.title, opponent.rating === null ? null : `Rating ${opponent.rating}`]
            .filter(Boolean)
            .join(" · ") || " "}
        </Text>
        <View
          style={styles.bar}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: DECK_SIZE, now: foundation }}
        >
          <View style={[styles.fill, { width: `${(foundation / DECK_SIZE) * 100}%` }]} />
        </View>
        <Text style={styles.meta}>
          {foundation} / {DECK_SIZE} on foundations
          {connected ? "" : " · reconnecting…"}
        </Text>
      </View>
      {progress !== null && (
        <View style={!connected && styles.faded}>
          <OpponentBoardShape board={progress.board} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.25)",
  },
  info: { flex: 1, gap: 3 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { color: "#fff", fontSize: 15, fontWeight: "600", flexShrink: 1 },
  ghost: {
    color: "#1b1b1b",
    backgroundColor: "#e8d9ff",
    fontSize: 10,
    fontWeight: "700",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  meta: { color: "#c9e3d2", fontSize: 11 },
  bar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.15)",
    overflow: "hidden",
  },
  fill: { height: 8, backgroundColor: "#7fd19b" },
  faded: { opacity: 0.4 },
});
