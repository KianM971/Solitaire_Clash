import { MATCH_FORMATS } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import { colors, maxScale, type } from "../../ui/theme.ts";
import { FORMAT_TEXT } from "./format.ts";
import { scoreOf, spokenScore } from "./series.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** "1–0 Best of 3", your wins first, on a result. */
export function SeriesScore({ session }: { session: MatchSession }) {
  const series = useMatchState(session, (state) => state.series);
  const info = useMatchState(session, (state) => state.info);
  if (series === null || info === null) return null;
  const you = info.you.playerId;
  const score = scoreOf(series, you);
  return (
    <View
      style={styles.plate}
      accessible
      accessibilityLabel={spokenScore(series, you, info.opponents[0]?.displayName ?? "opponent")}
    >
      <Text style={styles.score} maxFontSizeMultiplier={maxScale.large}>
        {score.you}
        <Text style={styles.dash}>–</Text>
        <Text style={styles.opponent}>{score.opponent}</Text>
      </Text>
      <Text style={styles.format} maxFontSizeMultiplier={maxScale.large}>
        {FORMAT_TEXT.bestOf3.name}
      </Text>
    </View>
  );
}

/** During a game: one crown for each win a player needs. The ones still to win are small and dim. */
export function SeriesCrowns({ session, player }: { session: MatchSession; player: boolean }) {
  const series = useMatchState(session, (state) => state.series);
  const you = useMatchState(session, (state) => state.info?.you.playerId);
  if (series === null || you === undefined) return null;
  const score = scoreOf(series, you);
  const wins = player ? score.you : score.opponent;
  const { winsNeeded } = MATCH_FORMATS.bestOf3;
  return (
    <View
      style={[styles.crowns, !player && styles.right]}
      accessible
      accessibilityLabel={`${player ? "You have" : "Opponent has"} ${wins} of ${winsNeeded} wins`}
    >
      {Array.from({ length: winsNeeded }, (_, index) => index + 1).map((win) => (
        <Crown key={win} color={player ? colors.accent : colors.opponent} won={win <= wins} />
      ))}
    </View>
  );
}

/** Three points on a band. */
function Crown({ color, won }: { color: string; won: boolean }) {
  const fill = won ? color : MISSING;
  return (
    <View style={[styles.crown, !won && styles.missing]}>
      <View style={[styles.point, styles.leftPoint, { borderBottomColor: fill }]} />
      <View style={[styles.point, styles.middlePoint, { borderBottomColor: fill }]} />
      <View style={[styles.point, styles.rightPoint, { borderBottomColor: fill }]} />
      <View style={[styles.band, { backgroundColor: fill }]} />
    </View>
  );
}

const MISSING = "#8a7a7f";

const styles = StyleSheet.create({
  plate: {
    alignSelf: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    columnGap: 10,
    paddingHorizontal: 16,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "#a87a3c",
    backgroundColor: colors.background,
  },
  score: {
    fontFamily: "FredokaBold",
    fontSize: 24,
    color: colors.accent,
    fontVariant: ["tabular-nums"],
  },
  dash: { color: colors.text },
  opponent: { color: colors.opponent },
  format: { ...type.body, fontFamily: "FredokaSemiBold", color: colors.text },
  crowns: { flexDirection: "row", gap: 5, height: 14, alignItems: "flex-end" },
  right: { justifyContent: "flex-end" },
  crown: { width: 18, height: 13 },
  missing: { transform: [{ scale: 0.7 }] },
  point: {
    position: "absolute",
    bottom: 4,
    width: 0,
    height: 0,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
  },
  leftPoint: { left: 0, borderRightWidth: 9, borderBottomWidth: 7 },
  middlePoint: { left: 4, borderLeftWidth: 5, borderRightWidth: 5, borderBottomWidth: 9 },
  rightPoint: { right: 0, borderLeftWidth: 9, borderBottomWidth: 7 },
  band: { position: "absolute", bottom: 0, width: 18, height: 5 },
});
