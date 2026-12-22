import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { iconColors } from "./iconColors";
import type { MenuIconName } from "./menuItems";

/** Placeholder art: simple brass shapes on black. */
export function MenuIcon({ name }: { name: MenuIconName }) {
  return <View style={styles.plate}>{PICTURES[name]}</View>;
}

function Glyph({ text, size }: { text: string; size: number }) {
  return (
    <Text
      style={[styles.glyph, { fontSize: size, lineHeight: size * 1.2 }]}
      allowFontScaling={false}
    >
      {text}
    </Text>
  );
}

const { brass, lacquer } = iconColors;

const styles = StyleSheet.create({
  plate: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: lacquer,
  },
  glyph: { color: brass },
  coin: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: brass,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    width: 23,
    height: 32,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: brass,
    alignItems: "center",
    justifyContent: "center",
  },
  cardInside: {
    width: 10,
    height: 10,
    backgroundColor: brass,
    transform: [{ rotate: "45deg" }],
  },
  table: {
    width: 36,
    height: 23,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: brass,
    padding: 3,
  },
  tableInside: { flex: 1, borderRadius: 7, borderWidth: 1, borderColor: brass },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 4 },
  bar: { width: 6, borderRadius: 1.5, backgroundColor: brass },
  sliders: { gap: 12 },
  slider: { width: 28, height: 2, borderRadius: 1, backgroundColor: brass },
  knob: {
    position: "absolute",
    top: -4,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: brass,
    backgroundColor: lacquer,
  },
});

const PICTURES: Record<MenuIconName, ReactNode> = {
  rewards: (
    <View style={styles.coin}>
      <Glyph text={"\u2666\uFE0E"} size={16} />
    </View>
  ),
  faces: (
    <View style={styles.card}>
      <Glyph text={"\u2660\uFE0E"} size={16} />
    </View>
  ),
  backs: (
    <View style={styles.card}>
      <View style={styles.cardInside} />
    </View>
  ),
  tables: (
    <View style={styles.table}>
      <View style={styles.tableInside} />
    </View>
  ),
  stats: (
    <View style={styles.bars}>
      <View style={[styles.bar, { height: 10 }]} />
      <View style={[styles.bar, { height: 17 }]} />
      <View style={[styles.bar, { height: 24 }]} />
    </View>
  ),
  howToPlay: <Glyph text="?" size={26} />,
  settings: (
    <View style={styles.sliders}>
      <View style={styles.slider}>
        <View style={[styles.knob, { left: 4 }]} />
      </View>
      <View style={styles.slider}>
        <View style={[styles.knob, { right: 4 }]} />
      </View>
    </View>
  ),
};
