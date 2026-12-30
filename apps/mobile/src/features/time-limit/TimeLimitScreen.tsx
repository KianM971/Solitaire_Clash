import { DECK_SIZE, foundationCount } from "@solitaire-clash/shared";
import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { preloadSounds } from "../../lib/sound";
import { colors, maxScale } from "../../ui/theme";
import { Countdown } from "../match/CountdownOverlay";
import { SoloTable } from "../single-player/SoloTable";
import { useDelayed } from "../single-player/useDelayed";
import { CountdownClock, clockStyles } from "./CountdownClock";
import { TIME_LIMIT_MS } from "./clock";
import { TimeLimitResultPanel } from "./TimeLimitResultPanel";
import { type TimeLimitControls, useTimeLimitGame } from "./useTimeLimitGame";

const CELEBRATE_AFTER_MS = 260;
/** Lets the cards fly first. */
const CLEARED_AFTER_MS = 1300;
/** A moment to see the final board, so a tap meant for a card does not land on a button. */
const TIME_UP_AFTER_MS = 800;

/** The 2-minute mode alone: as many cards home as possible, or the whole deal. Works offline. */
export function TimeLimitScreen() {
  const router = useRouter();
  const controls = useTimeLimitGame();
  const { view, run, phase, ending, won } = controls;
  useEffect(() => preloadSounds(), []);
  const celebrate = useDelayed(won, CELEBRATE_AFTER_MS);
  const showResult = useDelayed(ending !== null, won ? CLEARED_AFTER_MS : TIME_UP_AFTER_MS);

  const running = phase === "running" && ending === null;
  const goHome = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const confirmHome = () => {
    if (!running) {
      goHome();
      return;
    }
    Alert.alert("Leave this game?", "It will not count. The clock keeps running.", [
      { text: "Keep playing", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: goHome },
    ]);
  };

  const cards = foundationCount(view);
  return (
    <View style={styles.screen}>
      {/* A swipe from the edge would leave without asking. */}
      <Stack.Screen options={{ gestureEnabled: !running }} />
      <SoloTable
        controls={controls}
        onHome={confirmHome}
        locked={!running}
        celebrate={celebrate}
        stats={
          <>
            <View
              style={clockStyles.box}
              accessible
              accessibilityLabel={`${cards} of ${DECK_SIZE} cards on the foundations`}
            >
              <Text style={clockStyles.label} maxFontSizeMultiplier={maxScale.tight}>
                Cards
              </Text>
              <Text style={clockStyles.time} maxFontSizeMultiplier={maxScale.tight}>
                {cards}
              </Text>
            </View>
            <TimeLeft controls={controls} running={running} />
          </>
        }
      >
        <Countdown startsAt={run.startsAt} now={Date.now} />
      </SoloTable>
      {showResult && ending !== null && (
        <TimeLimitResultPanel ending={ending} onPlayAgain={controls.newGame} onDone={goHome} />
      )}
    </View>
  );
}

/** Ticks on its own, so the board never re-renders for the clock. */
function TimeLeft({ controls, running }: { controls: TimeLimitControls; running: boolean }) {
  const { run, game } = controls;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((count) => count + 1), 100);
    return () => clearInterval(timer);
  }, [running]);
  const left = run.endsAt - (game.finishedAt ?? Date.now());
  return <CountdownClock leftMs={Math.min(left, TIME_LIMIT_MS)} running={running} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
});
