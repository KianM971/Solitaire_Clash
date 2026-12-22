import type { MatchEndMessage } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "../../ui/Button.tsx";
import { colors, maxScale } from "../../ui/theme.ts";
import { RatingResult } from "../rating/RatingResult.tsx";
import { endReasonText, standingRows } from "./format.ts";
import { MatchReward } from "./MatchReward.tsx";
import type { MatchInfo } from "./matchStore.ts";
import { ResultPanel } from "./ResultPanel.tsx";
import { SeriesBreak, SeriesGames } from "./SeriesResult.tsx";
import { SeriesScore } from "./SeriesScore.tsx";
import { gameRows, seriesOutcome, seriesReasonText } from "./series.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/**
 * The server's verdict and reward: of the match, of one game between two games of a series, or of
 * the whole series. Everything here is shown as the server sent it.
 */
export function MatchEndOverlay({
  session,
  onDone,
  onLeaveSeries,
}: {
  session: MatchSession;
  onDone: () => void;
  onLeaveSeries: () => void;
}) {
  const result = useMatchState(session, (state) => state.result);
  const outcome = useMatchState(session, (state) => state.outcome);
  const info = useMatchState(session, (state) => state.info);
  const rewards = useMatchState(session, (state) => state.rewards);
  const series = useMatchState(session, (state) => state.series);
  const seriesGames = useMatchState(session, (state) => state.seriesGames);
  if (result === null || outcome === null || info === null) return null;

  const you = info.you.playerId;
  const opponentName = info.opponents[0]?.displayName ?? "Your opponent";
  const reward = <MatchReward changes={rewards.flatMap(({ changes }) => changes)} />;

  if (series === null) {
    return (
      <ResultPanel
        outcome={outcome}
        reason={endReasonText(result, you, opponentName)}
        below={reward}
      >
        <Standings result={result} info={info} opponentName={opponentName} />
        <RatingResult rating={result.rating} />
        <Button label="Done" kind="primary" onPress={onDone} />
      </ResultPanel>
    );
  }
  if (series.result === null) {
    return (
      <ResultPanel
        key={info.matchId}
        outcome={outcome}
        subject={`Game ${series.gameNumber}`}
        reason={endReasonText(result, you, opponentName)}
      >
        <SeriesBreak session={session} onLeave={onLeaveSeries} />
        <Standings result={result} info={info} opponentName={opponentName} />
      </ResultPanel>
    );
  }
  return (
    <ResultPanel
      key="series"
      outcome={seriesOutcome(series, you) ?? outcome}
      subject="Best of 3"
      reason={seriesReasonText(series.result, you, opponentName)}
      below={reward}
    >
      <SeriesScore session={session} />
      <SeriesGames rows={gameRows(seriesGames, series, you, opponentName)} />
      <RatingResult rating={result.rating} />
      <Button label="Done" kind="primary" onPress={onDone} />
    </ResultPanel>
  );
}

function Standings({
  result,
  info,
  opponentName,
}: {
  result: MatchEndMessage;
  info: MatchInfo;
  opponentName: string;
}) {
  const rows = standingRows(result, info.you.playerId, info.startsAt);
  if (rows.length === 0) return null;
  return (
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
  );
}

const styles = StyleSheet.create({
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
