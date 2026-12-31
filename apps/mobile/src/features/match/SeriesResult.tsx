import type { ReactNode } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { Button } from "../../ui/Button.tsx";
import { colors, maxScale, type } from "../../ui/theme.ts";
import { useAnnouncement } from "../how-to-play/screenReader.ts";
import { DevPanel } from "./DevPanel.tsx";
import { ResultCard } from "./ResultPanel.tsx";
import { type BreakStatus, breakStatus, type GameRow } from "./series.ts";
import { type MatchSession, useMatchState, useServerNow } from "./useMatch.ts";

/** Between two games: when it goes on. The next game starts by itself. */
export function SeriesBreak({
  session,
  onLeave,
  children,
}: {
  session: MatchSession;
  onLeave: () => void;
  /** The game that just ended, below the countdown. */
  children: ReactNode;
}) {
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
      <ResultCard>
        <NextGame status={status} />
        {children}
      </ResultCard>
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
      <View style={styles.tile}>
        <Image
          source={require("../../../assets/club/timer.png")}
          style={styles.timer}
          resizeMode="contain"
        />
      </View>
      <Text style={styles.nextText} maxFontSizeMultiplier={maxScale.large}>
        {text}
      </Text>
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
          style={[styles.game, gameNumber > 1 && styles.line]}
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
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    // As high with a number as with three lines of text, so the button below stays where it is.
    minHeight: 78,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: colors.accent,
  },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
  },
  timer: { width: 26, height: 27 },
  nextText: { ...type.body, fontFamily: "FredokaBold", flex: 1, color: "#1b2435" },
  seconds: { ...type.title, fontSize: 38, color: "#1b2435", fontVariant: ["tabular-nums"] },
  games: { alignSelf: "stretch", gap: 10 },
  game: { gap: 1 },
  line: { borderTopWidth: 1, borderColor: "#c9ae8c", paddingTop: 10 },
  gameHead: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  gameName: { ...type.body, fontFamily: "FredokaBold", color: "#291c24" },
  detail: { ...type.small, color: "#594039" },
  win: { color: "#1d5459" },
  loss: { color: "#b82c3b" },
  draw: { color: "#291c24" },
  aborted: { color: "#291c24" },
  unknown: { color: "#594039" },
});
