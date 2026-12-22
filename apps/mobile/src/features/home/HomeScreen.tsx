import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { hasPublicQueue } from "../../net/connect";
import { Button } from "../../ui/Button";
import { colors, maxScale, type } from "../../ui/theme";
import { ModeButton } from "./ModeButton";
import { TwinHands } from "./TwinHands";

/** The start of the app. The buttons sit at the bottom, within thumb reach. */
export function HomeScreen() {
  // Navigates with router.push rather than <Link asChild>: Link's asChild drops a Pressable's
  // function style, which once left the button white on white.
  const router = useRouter();
  const canFindMatch = hasPublicQueue();
  return (
    <SafeAreaView style={styles.screen}>
      {/* Scrolls only if it does not fit, for example with very large text. */}
      <ScrollView contentContainerStyle={styles.content} alwaysBounceVertical={false}>
        <View style={styles.hero}>
          <TwinHands />
          <View style={styles.heading}>
            <Text
              style={styles.title}
              maxFontSizeMultiplier={maxScale.large}
              accessibilityRole="header"
            >
              Solitaire Clash
            </Text>
            <Text style={styles.tagline}>Same deal. First to clear it wins.</Text>
          </View>
        </View>
        <View style={styles.modes}>
          <ModeButton
            title="Play a friend"
            detail="Send an invite or enter a code"
            primary
            onPress={() => router.push("/invite")}
          />
          <ModeButton
            title="Find a match"
            detail={canFindMatch ? "Race someone new" : "Not on this server yet"}
            disabled={!canFindMatch}
            onPress={() => router.push("/match")}
          />
          <ModeButton
            title="Play solo"
            detail="Practice at your own pace"
            onPress={() => router.push("/play")}
          />
          <View style={styles.links}>
            <Button label="Stats" kind="plain" onPress={() => router.push("/stats")} />
            <Button label="Settings" kind="plain" onPress={() => router.push("/settings")} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 16, paddingBottom: 8 },
  hero: { flexGrow: 1, justifyContent: "center", gap: 36, paddingBottom: 28 },
  heading: { alignItems: "center", gap: 8 },
  title: {
    ...type.display,
    color: colors.text,
    // A little smaller than the style, so the name fits on one line.
    fontSize: 40,
    textAlign: "center",
  },
  tagline: { color: colors.textDim, fontSize: 17, textAlign: "center" },
  links: { flexDirection: "row", justifyContent: "center", gap: 24 },
  modes: { gap: 10, width: "100%", maxWidth: 420, alignSelf: "center" },
});
