import { StyleSheet, Text, View } from "react-native";
import { colors, maxScale, type } from "../../ui/theme.ts";
import { scoreOf, spokenScore } from "./series.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** "You 1 : 0 Kian". In the header it also says which game is running. */
export function SeriesScore({ session, inHeader }: { session: MatchSession; inHeader?: boolean }) {
  const series = useMatchState(session, (state) => state.series);
  const info = useMatchState(session, (state) => state.info);
  if (series === null || info === null) return null;
  const you = info.you.playerId;
  const opponentName = info.opponents[0]?.displayName ?? "Opponent";
  const score = scoreOf(series, you);
  const size = inHeader ? styles.small : styles.large;
  const limit = inHeader ? maxScale.tight : maxScale.large;
  return (
    <View style={styles.row} accessible accessibilityLabel={spokenScore(series, you, opponentName)}>
      <Text style={[size, styles.you]} maxFontSizeMultiplier={limit}>
        You
      </Text>
      <Text style={[size, styles.score]} maxFontSizeMultiplier={limit}>
        {score.you} : {score.opponent}
      </Text>
      {/* Only a long name gives way. */}
      <Text style={[size, styles.opponent]} maxFontSizeMultiplier={limit} numberOfLines={1}>
        {opponentName}
      </Text>
      {inHeader && (
        <Text style={[size, styles.game]} maxFontSizeMultiplier={limit}>
          · Game {series.gameNumber}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignSelf: "stretch",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 12,
  },
  small: type.small,
  large: type.title,
  you: { color: colors.accent, flexShrink: 0 },
  score: { color: colors.text, flexShrink: 0, fontVariant: ["tabular-nums"] },
  opponent: { color: colors.opponent, flexShrink: 1, minWidth: 0 },
  game: { color: colors.textDim, flexShrink: 0 },
});
