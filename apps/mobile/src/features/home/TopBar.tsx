import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { RoundButton } from "../../ui/RoundButton";
import { colors, MAX_CONTENT_WIDTH, space } from "../../ui/theme";
import { CoinBalance } from "../customise/CoinBalance";
import { DailyRing } from "../rewards/DailyRing";

/** The daily reward, the coins and the menu. The first two show up once the account is known. */
export function TopBar() {
  const router = useRouter();
  return (
    <View style={styles.bar}>
      {/* As wide as the menu button, so the coins are centered and nothing moves. */}
      <View style={styles.side}>
        <DailyRing onPress={() => router.push("/rewards")} />
      </View>
      <View style={styles.middle}>
        <CoinBalance />
      </View>
      <RoundButton label="Menu" onPress={() => router.push("/menu")}>
        <View style={styles.menu}>
          <View style={styles.menuLine} />
          <View style={styles.menuLine} />
          <View style={styles.menuLine} />
        </View>
      </RoundButton>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    paddingHorizontal: space.side,
  },
  side: { width: 44, height: 44 },
  middle: { flex: 1, alignItems: "center" },
  menu: { gap: 4 },
  menuLine: { width: 16, height: 2, borderRadius: 1, backgroundColor: colors.text },
});
