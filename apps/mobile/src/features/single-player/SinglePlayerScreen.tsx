import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { preloadSounds } from "../../lib/sound";
import { Board } from "../board/Board";
import { colors } from "../board/theme";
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

  const confirmNewGame = () => {
    if (won || game.history.length === 0) {
      controls.newGame();
      return;
    }
    Alert.alert("Start a new game?", "This game will be lost.", [
      { text: "Keep playing", style: "cancel" },
      { text: "New game", style: "destructive", onPress: controls.newGame },
    ]);
  };

  const goHome = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={goHome} hitSlop={12}>
          <Text style={styles.headerButton}>{"\u2039"} Home</Text>
        </Pressable>
        <View style={styles.stats}>
          <Clock game={game} />
          <Text style={styles.stat}>{view.moveCount} moves</Text>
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
            <Text style={styles.winTitle}>Cleared!</Text>
            <Text style={styles.winDetail}>
              {formatTime(elapsedMs(game, Date.now()))} · {view.moveCount} moves
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={controls.newGame}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryLabel}>New game</Text>
            </Pressable>
          </Animated.View>
        )}
      </View>

      <View style={styles.toolbar}>
        <ToolbarButton label="New" onPress={confirmNewGame} />
        <View style={styles.toolbarMiddle}>
          {controls.canAutoComplete && (
            <ToolbarButton label="Auto-complete" onPress={controls.autoComplete} highlight />
          )}
        </View>
        <ToolbarButton label="Undo" onPress={controls.undo} disabled={!controls.canUndo} />
      </View>
    </View>
  );
}

function ToolbarButton({
  label,
  onPress,
  disabled = false,
  highlight = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  highlight?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        styles.toolbarButton,
        highlight && styles.highlight,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.toolbarLabel, highlight && styles.highlightLabel]}>{label}</Text>
    </Pressable>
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
  return <Text style={styles.stat}>{formatTime(elapsedMs(game, running ? now : Date.now()))}</Text>;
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

function formatTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.table,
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
    backgroundColor: colors.tableDark,
  },
  toolbarMiddle: {
    flex: 1,
    alignItems: "center",
  },
  toolbarButton: {
    minWidth: 76,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.button,
  },
  toolbarLabel: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "600",
  },
  highlight: {
    backgroundColor: colors.accent,
  },
  highlightLabel: {
    color: colors.black,
  },
  pressed: {
    opacity: 0.7,
  },
  disabled: {
    opacity: 0.35,
  },
  winPanel: {
    position: "absolute",
    left: 24,
    right: 24,
    bottom: 24,
    padding: 20,
    borderRadius: 18,
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(0,0,0,0.72)",
    zIndex: 5000,
  },
  winTitle: {
    color: colors.accent,
    fontSize: 28,
    fontWeight: "800",
  },
  winDetail: {
    color: colors.text,
    fontSize: 16,
    fontVariant: ["tabular-nums"],
  },
  primaryButton: {
    marginTop: 8,
    minHeight: 50,
    paddingHorizontal: 32,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
  primaryLabel: {
    color: colors.black,
    fontSize: 18,
    fontWeight: "700",
  },
});
