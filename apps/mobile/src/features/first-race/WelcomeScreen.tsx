import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { firstRun } from "../../lib/settingsStorage";
import { Button } from "../../ui/Button";
import { colors, MAX_CONTENT_WIDTH, maxScale, space, type } from "../../ui/theme";
import { TwinHands } from "../home/TwinHands";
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
    <SafeAreaView style={styles.screen}>
      <StepHeader onSkip={skip} />
      <ScrollView contentContainerStyle={styles.content} alwaysBounceVertical={false}>
        <View style={styles.hero}>
          <TwinHands />
          <View style={styles.texts}>
            <Text
              style={styles.title}
              maxFontSizeMultiplier={maxScale.large}
              accessibilityRole="header"
            >
              Solitaire is a race now
            </Text>
            <Text style={styles.text}>
              You and your opponent get the same cards. Clear yours first to win.
            </Text>
            <Text style={styles.text}>
              Your first opponent is a ghost: it plays by itself and is not a live player.
            </Text>
          </View>
        </View>
      </ScrollView>
      {/* Not part of what scrolls, so every way on is in sight with large text too. */}
      <View style={styles.buttons}>
        <Button label="Show me how" kind="primary" onPress={showHow} />
        <Button label="I know solitaire" onPress={race} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingHorizontal: 24 },
  hero: { flexGrow: 1, justifyContent: "center", gap: 32, paddingBottom: 12 },
  texts: { gap: 12, maxWidth: MAX_CONTENT_WIDTH, alignSelf: "center" },
  title: {
    ...type.display,
    color: colors.text,
    // A little smaller than the style, because it is a whole sentence.
    fontSize: 36,
    lineHeight: 42,
    textAlign: "center",
  },
  text: { color: colors.textDim, fontSize: 17, lineHeight: 24, textAlign: "center" },
  buttons: {
    gap: 10,
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    paddingHorizontal: space.side,
    paddingTop: 8,
    paddingBottom: 12,
  },
});
