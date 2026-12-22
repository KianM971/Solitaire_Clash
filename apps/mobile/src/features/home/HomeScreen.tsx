import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSoloStats } from "../../lib/settingsStorage";
import { RoundButton } from "../../ui/RoundButton";
import { colors, MAX_CONTENT_WIDTH, maxScale, space, type } from "../../ui/theme";
import { ModeDock } from "./ModeDock";
import { FIRST_SELECTED, type Mode } from "./modes";
import { OpponentChoice } from "./OpponentChoice";

/** The start of the app. The ways to play are at the bottom, within thumb reach. */
export function HomeScreen() {
  // Navigates with router.push rather than <Link asChild>: Link's asChild drops a Pressable's
  // function style, which once left the button white on white.
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { streak } = useSoloStats();
  const [selected, setSelected] = useState(FIRST_SELECTED);
  const [opponentFor, setOpponentFor] = useState<Mode | null>(null);

  const play = (mode: Mode) => {
    if (mode.format === null) router.push("/play");
    else setOpponentFor(mode);
  };
  /** The screen after this one needs to know what was chosen here, so nobody is asked twice. */
  const race = (pathname: "/invite" | "/match", { format }: Mode) => {
    setOpponentFor(null);
    router.push({ pathname, params: { format } });
  };
  const alone = ({ alone: screen }: Mode) => {
    setOpponentFor(null);
    if (screen !== undefined) router.push(screen);
  };

  return (
    // Scrolls only if it does not fit, for example with very large text.
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 8 }]}
      alwaysBounceVertical={false}
    >
      <View style={styles.bar}>
        {/* Equal sides, so what goes in the middle is centered: coins, and here the daily streak. */}
        <View style={styles.side} />
        <View style={styles.middle} />
        <RoundButton label="Menu" onPress={() => router.push("/menu")}>
          <View style={styles.menu}>
            <View style={styles.menuLine} />
            <View style={styles.menuLine} />
            <View style={styles.menuLine} />
          </View>
        </RoundButton>
      </View>
      <View style={styles.hero}>
        <Text
          style={[styles.headline, streak === 0 && styles.sentence]}
          maxFontSizeMultiplier={maxScale.large}
          accessibilityRole="header"
        >
          {streak > 0 ? `${streak} win streak` : "Same deal. First to clear it wins."}
        </Text>
      </View>
      <View style={[styles.dock, { minHeight: height * 0.4, paddingBottom: insets.bottom + 16 }]}>
        {opponentFor === null ? (
          <ModeDock selected={selected} onSelect={setSelected} onPlay={play} />
        ) : (
          <OpponentChoice
            mode={opponentFor}
            onFriend={() => race("/invite", opponentFor)}
            onAlone={() => alone(opponentFor)}
            onFindMatch={() => race("/match", opponentFor)}
            onBack={() => setOpponentFor(null)}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    paddingHorizontal: space.side,
  },
  side: { width: 44 },
  middle: { flex: 1, alignItems: "center" },
  menu: { gap: 4 },
  menuLine: { width: 16, height: 2, borderRadius: 1, backgroundColor: colors.text },
  hero: {
    flexGrow: 1,
    justifyContent: "center",
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    paddingHorizontal: space.side,
    paddingVertical: 24,
  },
  headline: { ...type.display, color: colors.text, textAlign: "center" },
  /** A little smaller than the style, because it is a whole sentence. */
  sentence: { fontSize: 40, lineHeight: 48 },
  dock: {
    justifyContent: "center",
    paddingTop: 28,
    borderTopLeftRadius: 84,
    borderTopRightRadius: 84,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
    // The chips at the sides leave the screen on small phones.
    overflow: "hidden",
  },
});
