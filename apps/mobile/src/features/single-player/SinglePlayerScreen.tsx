import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSoloStats } from "../../lib/settingsStorage";
import { preloadSounds } from "../../lib/sound";
import { Button } from "../../ui/Button";
import { colors, maxScale, radius, type } from "../../ui/theme";
import { Board } from "../board/Board";
import { formatClock } from "../match/format";
import { elapsedMs, type SinglePlayerGame } from "./game";
import { useSinglePlayerGame } from "./useSinglePlayerGame";

/**
 * Offline single-player Klondike. Portrait and one-handed: the board fills the screen and every
 * control sits in the bottom bar within thumb reach. Undo exists here only; the board knows
 * nothing about it, so server matches can reuse the board without undo.
 */
const CELEBRATE_AFTER_MS = 260;

export function SinglePlayerScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const controls = useSinglePlayerGame();
  const { game, view, won } = controls;

  useEffect(() => preloadSounds(), []);
  const celebrate = useDelayed(won, CELEBRATE_AFTER_MS);

  const stats = useSoloStats();
  const beatRecord = won && stats.won > 1 && stats.fastestWinMs === elapsedMs(game, 0);

  const running = game.startedAt !== null && !won;
  const giveUpFirst = (title: string, action: string, go: () => void) => {
    if (!running) {
      go();
      return;
    }
    Alert.alert(title, "This game will count as a loss.", [
      { text: "Keep playing", style: "cancel" },
      { text: action, style: "destructive", onPress: go },
    ]);
  };
  const confirmNewGame = () => giveUpFirst("Start a new game?", "New game", controls.newGame);
  const confirmHome = () =>
    giveUpFirst("Leave this game?", "Leave", () =>
      router.canGoBack() ? router.back() : router.replace("/"),
    );

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      {/* A swipe from the edge would leave without asking. */}
      <Stack.Screen options={{ gestureEnabled: !running }} />
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={confirmHome} hitSlop={12}>
          <Text style={styles.headerButton} maxFontSizeMultiplier={maxScale.tight}>
            {"\u2039"} Home
          </Text>
        </Pressable>
        <View style={styles.stats}>
          <Clock game={game} />
          <Text style={styles.stat} maxFontSizeMultiplier={maxScale.tight}>
            {view.moveCount} moves
          </Text>
        </View>
      </View>

      <View style={styles.boardArea}>
        <Board
          state={view}
          dealKey={game.seed}
          onMove={controls.play}
          disabled={won || controls.autoCompleting}
          celebrate={celebrate}
        />
        {won && (
          <Animated.View entering={FadeInDown.delay(900).duration(350)} style={styles.winPanel}>
            <Text style={styles.winTitle} maxFontSizeMultiplier={maxScale.large}>
              Cleared!
            </Text>
            <Text style={styles.winDetail} maxFontSizeMultiplier={maxScale.large}>
              {formatClock(elapsedMs(game, Date.now()), false)} · {view.moveCount} moves
            </Text>
            {beatRecord && (
              <Text style={styles.record} maxFontSizeMultiplier={maxScale.large}>
                Your fastest win!
              </Text>
            )}
            <Button label="New game" kind="primary" onPress={controls.newGame} />
          </Animated.View>
        )}
      </View>

      <View style={styles.toolbar}>
        <Button label="New" inBar onPress={confirmNewGame} />
        <View style={styles.toolbarMiddle}>
          {controls.canAutoComplete && (
            <Button label="Auto-complete" inBar kind="primary" onPress={controls.autoComplete} />
          )}
        </View>
        <Button label="Undo" inBar onPress={controls.undo} disabled={!controls.canUndo} />
      </View>
    </View>
  );
}

/** Ticks once a second on its own, so the board never re-renders for the clock. */
function Clock({ game }: { game: SinglePlayerGame }) {
  const [now, setNow] = useState(() => Date.now());
  const running = game.startedAt !== null && game.finishedAt === null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return (
    <Text style={styles.stat} maxFontSizeMultiplier={maxScale.tight}>
      {formatClock(elapsedMs(game, running ? now : Date.now()), false)}
    </Text>
  );
}

/** `value` once it has been true for `delayMs`: lets the last card land before the cascade. */
function useDelayed(value: boolean, delayMs: number): boolean {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (!value) {
      setDelayed(false);
      return;
    }
    const timer = setTimeout(() => setDelayed(true), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return value && delayed;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    height: 40,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerButton: {
    color: colors.textDim,
    fontSize: 16,
  },
  stats: {
    flexDirection: "row",
    gap: 14,
  },
  stat: {
    color: colors.text,
    fontSize: 15,
    fontVariant: ["tabular-nums"],
  },
  boardArea: {
    flex: 1,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 10,
    backgroundColor: colors.surface,
  },
  toolbarMiddle: {
    flex: 1,
    alignItems: "center",
  },
  winPanel: {
    position: "absolute",
    left: 24,
    right: 24,
    bottom: 24,
    padding: 20,
    borderRadius: radius.large,
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.sheet,
    borderWidth: 1,
    borderColor: colors.line,
    zIndex: 5000,
  },
  winTitle: {
    ...type.display,
    color: colors.positive,
  },
  record: { ...type.heading, color: colors.warning },
  winDetail: {
    color: colors.text,
    fontSize: 16,
    fontVariant: ["tabular-nums"],
  },
});
