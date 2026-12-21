import type { BoardShape } from "@solitaire-clash/shared";
import { StyleSheet, View } from "react-native";
import { colors } from "../../ui/theme.ts";

/**
 * A compact picture of the opponent's board: how many cards are still face down in each column.
 *
 * The contract sends no more than this: the other counts would let a player work out the opponent's
 * moves and narrow down their own hidden cards.
 */
export function OpponentBoardShape({ board }: { board: BoardShape }) {
  return (
    <View style={styles.row} accessibilityLabel="Opponent's face-down cards per column">
      {board.faceDownCounts.map((faceDownCount, index) => (
        // Columns have no identity beyond their position.
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven columns
        <View key={index} style={styles.column}>
          {Array.from({ length: faceDownCount }, (_, card) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: cards here are anonymous
            <View key={card} style={styles.back} />
          ))}
          {faceDownCount === 0 && <View style={styles.cleared} />}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 4 },
  column: { width: 12, alignItems: "center" },
  back: {
    width: 12,
    height: 5,
    marginBottom: 1,
    borderRadius: 1,
    backgroundColor: colors.cardBack,
  },
  cleared: { width: 12, height: 5, borderRadius: 1, backgroundColor: colors.opponent },
});
