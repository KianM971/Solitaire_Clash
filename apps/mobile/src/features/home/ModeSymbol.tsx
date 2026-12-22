import { StyleSheet, Text, View } from "react-native";
import { modeColors } from "../../ui/theme";
import type { ModeId } from "./modes";

/** The white picture on a mode's chip, drawn for a chip of 112. */
export function ModeSymbol({ id }: { id: ModeId }) {
  switch (id) {
    case "oneVsOne":
      return (
        <View style={styles.row}>
          <View style={[styles.card, { transform: [{ rotate: "-8deg" }] }]}>
            <Spade color={modeColors.oneVsOne} size={18} />
          </View>
          <View style={[styles.card, { transform: [{ rotate: "8deg" }] }]}>
            <Spade color={modeColors.oneVsOne} size={18} />
          </View>
        </View>
      );
    case "bestOf3":
      return (
        <View style={styles.row}>
          <View style={[styles.game, styles.won]} />
          <View style={[styles.game, styles.won]} />
          <View style={styles.game} />
        </View>
      );
    case "timeLimit":
      return (
        <View style={styles.clock}>
          <View style={[styles.hand, styles.minutes]} />
          <View style={[styles.hand, styles.seconds]} />
        </View>
      );
    case "solo":
      return <Spade color="white" size={50} />;
  }
}

function Spade({ color, size }: { color: string; size: number }) {
  return (
    <Text style={{ color, fontSize: size, lineHeight: size * 1.2 }} allowFontScaling={false}>
      {"\u2660\uFE0E"}
    </Text>
  );
}

const CLOCK = 46;
const LINE = 4;

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  card: {
    width: 28,
    height: 39,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "white",
  },
  game: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: "white" },
  won: { backgroundColor: "white" },
  clock: {
    width: CLOCK,
    height: CLOCK,
    borderRadius: CLOCK / 2,
    borderWidth: LINE,
    borderColor: "white",
  },
  /** Both hands meet in the middle. Positions count from inside the ring. */
  hand: { position: "absolute", borderRadius: LINE / 2, backgroundColor: "white" },
  minutes: { left: CLOCK / 2 - LINE * 1.5, top: 6, width: LINE, height: 15 },
  seconds: { left: CLOCK / 2 - LINE * 1.5, top: 17, width: 13, height: LINE },
});
