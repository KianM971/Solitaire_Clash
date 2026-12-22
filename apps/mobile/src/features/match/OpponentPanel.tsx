import { DECK_SIZE, tierFor } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import { colors, maxScale, radius } from "../../ui/theme.ts";
import { TierBadge } from "../rating/TierBadge.tsx";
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
  const tier = opponent.rating === null ? null : tierFor(opponent.rating);
  const rating = opponent.rating === null ? null : String(Math.round(opponent.rating));
  const meta = [opponent.title, tier?.name, rating].filter(Boolean);
  const spokenMeta = [opponent.title, tier?.name, rating && `rating ${rating}`].filter(Boolean);
  return (
    <View style={styles.panel}>
      <View style={styles.info}>
        <View style={styles.who}>
          {/* As high as the two lines beside it, so the panel does not grow. */}
          {tier !== null && <TierBadge tier={tier} size={30} />}
          <View style={styles.whoTexts}>
            <View style={styles.nameRow}>
              <Text style={styles.name} maxFontSizeMultiplier={maxScale.tight} numberOfLines={1}>
                {opponent.displayName}
              </Text>
              {opponent.isGhost && (
                <Text
                  style={styles.ghost}
                  maxFontSizeMultiplier={maxScale.tight}
                  accessibilityLabel="Ghost: not a live player"
                >
                  GHOST
                </Text>
              )}
            </View>
            <Text
              style={styles.meta}
              maxFontSizeMultiplier={maxScale.tight}
              accessibilityLabel={spokenMeta.join(", ") || undefined}
            >
              {meta.join(" · ") || " "}
            </Text>
          </View>
        </View>
        <View
          style={styles.bar}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: DECK_SIZE, now: foundation }}
        >
          <View style={[styles.fill, { width: `${(foundation / DECK_SIZE) * 100}%` }]} />
        </View>
        <Text style={styles.meta} maxFontSizeMultiplier={maxScale.tight}>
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
    borderRadius: radius.medium,
    backgroundColor: colors.surface,
  },
  info: { flex: 1, gap: 3 },
  who: { flexDirection: "row", alignItems: "center", gap: 7 },
  whoTexts: { flex: 1, gap: 3 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { color: colors.text, fontSize: 15, fontWeight: "500", flexShrink: 1 },
  ghost: {
    color: colors.onBright,
    backgroundColor: colors.warning,
    fontSize: 10,
    fontWeight: "500",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  meta: { color: colors.textDim, fontSize: 11 },
  bar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceRaised,
    overflow: "hidden",
  },
  fill: { height: 8, backgroundColor: colors.opponent },
  faded: { opacity: 0.4 },
});
