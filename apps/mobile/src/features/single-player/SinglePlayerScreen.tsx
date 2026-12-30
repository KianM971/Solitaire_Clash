import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Image, StyleSheet, Text } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSoloStats } from "../../lib/settingsStorage";
import { preloadSounds } from "../../lib/sound";
import { Button } from "../../ui/Button";
import { colors, maxScale, radius, type } from "../../ui/theme";
import { formatClock } from "../match/format";
import { elapsedMs, type SinglePlayerGame } from "./game";
import { SoloTable } from "./SoloTable";
import { useDelayed } from "./useDelayed";
import { useSinglePlayerGame } from "./useSinglePlayerGame";

const CELEBRATE_AFTER_MS = 260;

/** Offline single-player Klondike, without a time limit. */
export function SinglePlayerScreen() {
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
    <>
      {/* A swipe from the edge would leave without asking. */}
      <Stack.Screen options={{ gestureEnabled: !running }} />
      <SoloTable
        controls={controls}
        onHome={confirmHome}
        locked={won}
        celebrate={celebrate}
        stats={
          <>
            <Clock game={game} />
            <Text style={styles.stat} maxFontSizeMultiplier={maxScale.tight}>
              {view.moveCount} moves
            </Text>
          </>
        }
        toolbarLeft={<Button label="New" inBar onPress={confirmNewGame} />}
      >
        {won && (
          <Animated.View entering={FadeInDown.delay(900).duration(350)} style={styles.winPanel}>
            <Image
              source={require("../../../assets/club/cool.png")}
              resizeMode="contain"
              style={{ width: 94, height: 112 }}
            />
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
      </SoloTable>
    </>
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

const styles = StyleSheet.create({
  stat: {
    color: colors.text,
    ...type.heading,
    fontVariant: ["tabular-nums"],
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
    backgroundColor: "#123e39",
    boxShadow: "0 5px #a87a3c",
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
