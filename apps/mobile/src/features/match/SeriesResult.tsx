import { StyleSheet, Text, View } from "react-native";
import { Button } from "../../ui/Button.tsx";
import { colors, maxScale, radius, type } from "../../ui/theme.ts";
import { useAnnouncement } from "../how-to-play/screenReader.ts";
import { DevPanel } from "./DevPanel.tsx";
import { SeriesScore } from "./SeriesScore.tsx";
import { type BreakStatus, breakStatus, type GameRow } from "./series.ts";
import { type MatchSession, useMatchState, useServerNow } from "./useMatch.ts";

/** Between two games: the score and when it goes on. The next game starts by itself. */
export function SeriesBreak({ session, onLeave }: { session: MatchSession; onLeave: () => void }) {
  const nextGameAt = useMatchState(session, (state) => state.series?.nextGameAt ?? null);
  const connection = useMatchState(session, (state) => state.connection);
  const restoring = useMatchState(session, (state) => state.restoring);
  const opponentName = useMatchState(
    session,
    ({ info }) => info?.opponents[0]?.displayName ?? "Your opponent",
  );
  const opponentAway = useMatchState(session, ({ progress }) =>
    progress.some(({ connected }) => !connected),
  );
  const now = useServerNow(session);
  const status = breakStatus({
    nextGameAt,
    now,
    connection,
    restoring,
    opponentAway,
    opponentName,
  });
  return (
    <>
      <SeriesScore session={session} />
      <NextGame status={status} />
      <Button label={connection === "closed" ? "Close" : "Leave series"} onPress={onLeave} />
      <DevPanel dev={session.dev} />
    </>
  );
}

function NextGame({ status: { text, seconds } }: { status: BreakStatus }) {
  // Every new text is read out, but not every second.
  useAnnouncement(seconds === null ? text : `${text} ${seconds} seconds`, text);
  return (
    <View
      style={styles.next}
      accessible
      accessibilityRole="timer"
      accessibilityLabel={seconds === null ? text : `${text} ${seconds} seconds`}
    >
      <Text style={styles.nextText}>{text}</Text>
      {seconds !== null && (
        <Text style={styles.seconds} maxFontSizeMultiplier={maxScale.large}>
          {seconds}
        </Text>
      )}
    </View>
  );
}

/** How each game of a finished series went. */
export function SeriesGames({ rows }: { rows: readonly GameRow[] }) {
  return (
    <View style={styles.games}>
      {rows.map(({ gameNumber, outcome, verdict, detail }) => (
        <View
          key={gameNumber}
          style={styles.game}
          accessible
          accessibilityLabel={`Game ${gameNumber}: ${outcome === null ? "" : `${verdict}. `}${detail}`}
        >
          <View style={styles.gameHead}>
            <Text style={styles.gameName} maxFontSizeMultiplier={maxScale.large}>
              Game {gameNumber}
            </Text>
            <Text
              style={[styles.gameName, outcome === null ? styles.unknown : styles[outcome]]}
              maxFontSizeMultiplier={maxScale.large}
            >
              {verdict}
            </Text>
          </View>
          <Text style={styles.detail}>{detail}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  next: {
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    // As high with a number as with two lines of text, so the button below stays where it is.
    minHeight: 76,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.medium,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  nextText: { ...type.body, alignSelf: "stretch", color: colors.text, textAlign: "center" },
  seconds: { ...type.title, color: colors.text, fontVariant: ["tabular-nums"] },
  games: { alignSelf: "stretch", gap: 10, paddingVertical: 4 },
  game: { gap: 1 },
  gameHead: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  gameName: { ...type.body, fontWeight: "500", color: colors.text },
  detail: { ...type.small, fontWeight: "400", color: colors.textDim },
  win: { color: colors.positive },
  loss: { color: colors.negative },
  draw: { color: colors.text },
  aborted: { color: colors.text },
  unknown: { color: colors.textDim },
});
