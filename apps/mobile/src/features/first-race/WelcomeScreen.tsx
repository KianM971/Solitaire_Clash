import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { firstRun } from "../../lib/settingsStorage";
import { Button } from "../../ui/Button";
import { colors, maxScale, type } from "../../ui/theme";
import { TwinHands } from "../home/TwinHands";

/**
 * The first thing a new player sees: no account and no tutorial, one tap to the first race
 * (CLAUDE.md §13). Everyone knows solitaire, so it only says what is different here.
 */
export function WelcomeScreen() {
  const router = useRouter();
  const go = (to: "/first-race" | "/") => {
    // Already now, so a player who stops the race is not sent back here.
    firstRun.finish();
    router.replace(to);
  };
  return (
    <SafeAreaView style={styles.screen}>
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
        <View style={styles.buttons}>
          <Button label="Start my first race" kind="primary" onPress={() => go("/first-race")} />
          <Button label="Skip" kind="plain" onPress={() => go("/")} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 16, paddingBottom: 8 },
  hero: { flexGrow: 1, justifyContent: "center", gap: 40, paddingBottom: 28 },
  texts: { gap: 12, maxWidth: 420, alignSelf: "center" },
  title: {
    ...type.display,
    color: colors.text,
    // A little smaller than the style, because it is a whole sentence.
    fontSize: 36,
    lineHeight: 42,
    textAlign: "center",
  },
  text: { color: colors.textDim, fontSize: 17, lineHeight: 24, textAlign: "center" },
  buttons: { gap: 10, width: "100%", maxWidth: 420, alignSelf: "center" },
});
