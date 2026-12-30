import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../../ui/Button";
import { colors, maxScale } from "../../ui/theme";
import { Board } from "../board/Board";
import { TableBackground } from "../board/TableBackground";
import type { LocalGameControls } from "./useLocalGame";

interface SoloTableProps {
  readonly controls: LocalGameControls;
  readonly onHome: () => void;
  /** At the top right. */
  readonly stats: ReactNode;
  /** The board takes no touches. */
  readonly locked: boolean;
  readonly celebrate: boolean;
  /** At the left of the bottom bar. */
  readonly toolbarLeft?: ReactNode;
  /** On top of the board. */
  readonly children?: ReactNode;
}

/**
 * The screen of an offline game. Portrait and one-handed: the board fills the screen and every
 * control sits in the bottom bar within thumb reach.
 */
export function SoloTable({
  controls,
  onHome,
  stats,
  locked,
  celebrate,
  toolbarLeft,
  children,
}: SoloTableProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <TableBackground />
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={onHome} hitSlop={12}>
          <Text style={styles.headerButton} maxFontSizeMultiplier={maxScale.tight}>
            {"\u2039"} Home
          </Text>
        </Pressable>
        <View style={styles.stats}>{stats}</View>
      </View>

      <View style={styles.boardArea}>
        <Board
          continuousTable
          state={controls.view}
          dealKey={controls.game.seed}
          onMove={controls.play}
          disabled={locked || controls.autoCompleting}
          celebrate={celebrate}
        />
        {children}
      </View>

      <View style={styles.toolbar}>
        {toolbarLeft}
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

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    minHeight: 40,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerButton: {
    color: colors.textDim,
    fontFamily: "FredokaSemiBold",
    fontSize: 18,
  },
  stats: {
    flexDirection: "row",
    gap: 14,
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
    backgroundColor: "rgba(7,22,25,.38)",
  },
  toolbarMiddle: {
    flex: 1,
    alignItems: "center",
  },
});
