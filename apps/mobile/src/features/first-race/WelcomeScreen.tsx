import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInLeft, FadeInRight, ZoomIn } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { firstRun } from "../../lib/settingsStorage";
import { Button } from "../../ui/Button";
import { colors, MAX_CONTENT_WIDTH, maxScale, space, type } from "../../ui/theme";
import { PracticeView } from "../how-to-play/PracticeView";
import { StepHeader } from "../how-to-play/StepHeader";

/**
 * The first thing a new player sees: no account, and three ways on. The introduction leads to the
 * first race too, and can be skipped at any time (CLAUDE.md §13).
 */
export function WelcomeScreen() {
  const router = useRouter();
  const [showing, setShowing] = useState(false);
  const race = () => {
    firstRun.finish();
    router.replace("/first-race");
  };
  // Already at the first tap, so a player who stops halfway is not sent back here.
  const showHow = () => {
    firstRun.finish();
    setShowing(true);
  };
  const skip = () => {
    firstRun.finish();
    router.replace("/");
  };
  if (showing) {
    return <PracticeView doneLabel="Start my first race" onDone={race} onSkip={race} />;
  }
  return (
    <View style={styles.screen}>
      <View style={styles.hero}>
        <Image
          style={styles.full}
          resizeMode="stretch"
          source={require("../../../assets/club/hall.png")}
        />
        <Image
          style={styles.full}
          resizeMode="stretch"
          source={require("../../../assets/club/curtains.png")}
        />
        <Animated.Image
          entering={FadeInLeft.duration(620)}
          style={styles.king}
          source={require("../../../assets/club/hearts.png")}
          resizeMode="contain"
        />
        <Animated.Image
          entering={FadeInRight.duration(620)}
          style={[styles.king, { left: "51%", width: "48%" }]}
          source={require("../../../assets/club/spades.png")}
          resizeMode="contain"
        />
        <Image
          source={require("../../../assets/club/desk.png")}
          style={styles.desk}
          resizeMode="stretch"
        />
        <Animated.View entering={ZoomIn.duration(500)} style={styles.brand}>
          <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={styles.logo}>
            Soli<Text style={{ color: "#ffcc74" }}>Clash</Text>
          </Text>
        </Animated.View>
      </View>
      <SafeAreaView edges={["top"]} style={styles.skip}>
        <StepHeader onSkip={skip} />
      </SafeAreaView>
      <SafeAreaView edges={["bottom"]} style={styles.footer}>
        <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.buttons}>
          <Text style={styles.title} maxFontSizeMultiplier={maxScale.large}>
            Solitaire, but it’s a race
          </Text>
          <Text style={styles.text}>
            Same cards. First to clear wins. Your first race is against a ghost.
          </Text>
          <Button label="Play now" kind="primary" onPress={showHow} />
          <Button label="I know solitaire · Race a ghost" kind="plain" onPress={race} />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  hero: { flex: 1, overflow: "hidden" },
  full: { position: "absolute", width: "100%", height: "100%" },
  king: { position: "absolute", width: "53%", height: "48%", top: "47%", left: 0 },
  desk: { position: "absolute", width: "100%", height: "28%", top: "79%" },
  brand: { position: "absolute", width: "100%", bottom: "51%", paddingHorizontal: 16 },
  logo: {
    fontFamily: "Shrikhand",
    fontSize: 69,
    letterSpacing: -3.5,
    color: "#fff1dc",
    textAlign: "center",
    transform: [{ rotate: "-4deg" }],
    textShadowColor: "#34191a",
    textShadowOffset: { width: 0, height: 5 },
    textShadowRadius: 1,
  },
  skip: { position: "absolute", top: 0, width: "100%" },
  footer: { maxHeight: "48%", borderTopWidth: 3, borderColor: "#a87a3c" },
  buttons: {
    alignSelf: "center",
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    paddingHorizontal: space.side,
    paddingVertical: 14,
    gap: 12,
  },
  title: { ...type.title, color: colors.text, textAlign: "center" },
  text: { ...type.body, color: colors.textDim, textAlign: "center" },
});
