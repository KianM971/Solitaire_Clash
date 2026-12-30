import { Image, StyleSheet, View } from "react-native";
import { iconColors } from "./iconColors";
import type { MenuIconName } from "./menuItems";

const art = {
  rewards: require("../../../assets/club/chest.png"),
  faces: require("../../../assets/club/deal.png"),
  backs: require("../../../assets/club/royal.png"),
  tables: require("../../../assets/club/room-jack.png"),
  stats: require("../../../assets/club/shield.png"),
  howToPlay: require("../../../assets/club/joker.png"),
} as const;

export function MenuIcon({ name }: { name: MenuIconName }) {
  return (
    <View style={styles.plate}>
      {name === "settings" ? (
        <View style={styles.sliders}>
          <View style={styles.slider}>
            <View style={[styles.knob, { left: 4 }]} />
          </View>
          <View style={styles.slider}>
            <View style={[styles.knob, { right: 4 }]} />
          </View>
        </View>
      ) : (
        <Image
          source={art[name]}
          resizeMode={name === "tables" ? "cover" : "contain"}
          style={styles.picture}
        />
      )}
    </View>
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
  picture: { width: 39, height: 39, borderRadius: 6 },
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
