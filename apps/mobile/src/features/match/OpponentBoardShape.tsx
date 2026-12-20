import type { BoardShape } from "@solitaire-clash/shared";
import { StyleSheet, View } from "react-native";

/**
 * A compact picture of the opponent's board: how many cards are still face down in each column.
 *
 * Deliberately uses only `faceDownCount` per column. `faceUpCount`, `stockCount` and `wasteCount`
 * are not shown: sent on every move, they let a player work out the opponent's moves and narrow
 * down their own hidden cards (open question with the backend). Keep this the only component that
 * reads BoardShape's columns, so it is easy to cut down further.
 */
export function OpponentBoardShape({ board }: { board: BoardShape }) {
  return (
    <View style={styles.row} accessibilityLabel="Opponent's face-down cards per column">
      {board.tableau.map((column, index) => (
        // Columns have no identity beyond their position.
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed seven columns
        <View key={index} style={styles.column}>
          {Array.from({ length: column.faceDownCount }, (_, card) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: cards here are anonymous
            <View key={card} style={styles.back} />
          ))}
          {column.faceDownCount === 0 && <View style={styles.cleared} />}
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
    backgroundColor: "#2f5fa7",
  },
  cleared: { width: 12, height: 5, borderRadius: 1, backgroundColor: "#7fd19b" },
});
