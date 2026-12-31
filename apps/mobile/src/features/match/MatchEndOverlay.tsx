import type { MatchEndMessage } from "@solitaire-clash/shared";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Button } from "../../ui/Button.tsx";
import { colors, maxScale, type } from "../../ui/theme.ts";
import { RatingResult } from "../rating/RatingResult.tsx";
import { endReasonText, OUTCOME_TITLE, standingRows } from "./format.ts";
import { MatchReward } from "./MatchReward.tsx";
import type { MatchInfo, MatchOutcome } from "./matchStore.ts";
import { ResultCard, ResultPanel } from "./ResultPanel.tsx";
import { SeriesBreak, SeriesGames } from "./SeriesResult.tsx";
import { SeriesScore } from "./SeriesScore.tsx";
import { gameRows, gameTitle, seriesOutcome, seriesReasonText } from "./series.ts";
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
  // A ghost race runs on the phone, so no server paid what its economyEvent says.
  const changes = info.opponents.some(({ isGhost }) => isGhost)
    ? []
    : rewards.flatMap((reward) => reward.changes);
  /** Below the card once everything is over. */
  const ending = (
    <>
      {result.rating && (
        <View style={styles.rating}>
          <RatingResult rating={result.rating} />
        </View>
      )}
      <MatchReward changes={changes} />
      <Button label="Back to home" kind="primary" onPress={onDone} />
    </>
  );

  if (series === null) {
    return (
      <ResultPanel
        outcome={outcome}
        title={titleOf(outcome)}
        reason={endReasonText(result, you, opponentName)}
      >
        <ResultCard>
          <Standings result={result} info={info} opponentName={opponentName} />
        </ResultCard>
        {ending}
      </ResultPanel>
    );
  }
  if (series.result === null) {
    return (
      <ResultPanel
        key={info.matchId}
        outcome={outcome}
        title={gameTitle(series.gameNumber, outcome)}
        score={<SeriesScore session={session} />}
        reason={endReasonText(result, you, opponentName)}
      >
        <SeriesBreak session={session} onLeave={onLeaveSeries}>
          <Standings result={result} info={info} opponentName={opponentName} />
        </SeriesBreak>
      </ResultPanel>
    );
  }
  const verdict = seriesOutcome(series, you) ?? outcome;
  return (
    <ResultPanel
      key="series"
      outcome={verdict}
      title={titleOf(verdict)}
      spokenTitle={`Best of 3: ${titleOf(verdict)}`}
      score={<SeriesScore session={session} />}
      reason={seriesReasonText(series.result, you, opponentName)}
    >
      <ResultCard>
        <SeriesGames rows={gameRows(seriesGames, series, you, opponentName)} />
      </ResultCard>
      {ending}
    </ResultPanel>
  );
}

function titleOf(outcome: MatchOutcome): string {
  if (outcome === "win") return "You won!";
  return outcome === "loss" ? "So close!" : OUTCOME_TITLE[outcome];
}

/** Both players' foundation cards. A tap shows the rest. */
function Standings({
  result,
  info,
  opponentName,
}: {
  result: MatchEndMessage;
  info: MatchInfo;
  opponentName: string;
}) {
  const [details, setDetails] = useState(false);
  const you = info.you.playerId;
  const rows = standingRows(result, you, info.startsAt);
  if (rows.length === 0) return null;
  return (
    <>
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
              <Text
                style={styles.scoreName}
                maxFontSizeMultiplier={maxScale.tight}
                numberOfLines={1}
              >
                {entry.playerId === you ? "You" : opponentName}
              </Text>
              <Text style={styles.number} maxFontSizeMultiplier={maxScale.tight}>
                {entry.foundationCount}
              </Text>
            </View>
          </View>
        ))}
      </Pressable>
      {details && (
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
    </>
  );
}

const styles = StyleSheet.create({
  scores: { flexDirection: "row", alignSelf: "stretch", gap: 12 },
  score: { flex: 1, flexDirection: "row", alignItems: "center", gap: 9 },
  face: { width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: "#a87a3c" },
  scoreName: { ...type.body, color: "#291c24" },
  number: { ...type.title, fontSize: 30, color: "#21191a" },
  rating: { backgroundColor: colors.surface, padding: 12, borderRadius: 18 },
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
