import { useRouter } from "expo-router";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSoloStats } from "../../lib/settingsStorage";
import { winRate } from "../../lib/soloStats";
import { Button } from "../../ui/Button";
import { colors, MAX_CONTENT_WIDTH, maxScale, radius, type } from "../../ui/theme";
import { formatClock } from "../match/format";
import { RankGuide } from "../rating/RankGuide";

const NOTHING = "\u2013";

/** The player's solo results. Matches will come from the server once there are accounts. */
export function StatsScreen() {
  const router = useRouter();
  const stats = useSoloStats();
  const rate = winRate(stats);
  const fastest = stats.fastestWinMs === null ? NOTHING : formatClock(stats.fastestWinMs, false);
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.column, styles.content]}>
        <View style={styles.heading}>
          <Image
            source={require("../../../assets/club/shield.png")}
            resizeMode="contain"
            style={{ width: 56, height: 56 }}
          />
          <Text
            style={styles.title}
            accessibilityRole="header"
            maxFontSizeMultiplier={maxScale.large}
          >
            Your stats
          </Text>
          <Text style={styles.note}>
            Solo games on this phone. A game you start and don't finish counts as a loss.
          </Text>
        </View>
        <View style={styles.tiles}>
          <Tile label="Win rate" value={rate === null ? NOTHING : `${rate}%`} />
          <Tile label="Fastest win" value={fastest} />
          <Tile label="Win streak" value={String(stats.streak)} />
          <Tile label="Best streak" value={String(stats.bestStreak)} />
          <Tile label="Games won" value={String(stats.won)} />
          <Tile label="Games played" value={String(stats.played)} />
        </View>
        <RankGuide />
      </ScrollView>
      <View style={styles.column}>
        <Button
          label="Done"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        />
      </View>
    </SafeAreaView>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={styles.tile}
      accessible
      accessibilityLabel={`${label}: ${value === NOTHING ? "none yet" : value}`}
    >
      <Text
        style={styles.value}
        maxFontSizeMultiplier={maxScale.large}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text style={styles.label} maxFontSizeMultiplier={maxScale.label}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 24 },
  column: { width: "100%", maxWidth: MAX_CONTENT_WIDTH, alignSelf: "center" },
  content: { gap: 24, paddingBottom: 24 },
  heading: { alignItems: "center", gap: 8 },
  title: { ...type.title, color: colors.text, textAlign: "center" },
  note: { ...type.body, textAlign: "center", color: colors.textDim, fontSize: 15, lineHeight: 21 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  /** Two in a row: each takes at least 40% and they share the rest. */
  tile: {
    flexBasis: "40%",
    flexGrow: 1,
    gap: 4,
    padding: 18,
    borderRadius: radius.large,
    backgroundColor: colors.primary,
    borderColor: "#a87a3c",
    borderWidth: 2,
    boxShadow: "0 4px #b58b6a",
  },
  value: {
    ...type.title,
    color: "#8c2132",
    fontSize: 30,
    fontVariant: ["tabular-nums"],
  },
  label: { ...type.small, color: "#291c24" },
});
