import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../ui/Button";
import { colors } from "../ui/theme";

export default function HomeScreen() {
  // Navigates with router.push rather than <Link asChild>: Link's asChild drops a Pressable's
  // function style, which once left the button white on white.
  const router = useRouter();
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.heading}>
        <Text style={styles.title}>Solitaire{"\n"}Clash</Text>
        <Text style={styles.tagline}>Same deal. First to clear it wins.</Text>
      </View>
      {/* At the bottom, within thumb reach. */}
      <View style={styles.buttons}>
        <Button label="Play" kind="primary" onPress={() => router.push("/play")} />
        <Button label="Find a match" onPress={() => router.push("/match")} />
        <Button label="Play a friend" onPress={() => router.push("/invite")} />
        <Button label="Settings" kind="plain" onPress={() => router.push("/settings")} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 24 },
  heading: { flex: 1, justifyContent: "center", gap: 12 },
  title: {
    color: colors.text,
    fontSize: 52,
    lineHeight: 54,
    fontWeight: "800",
    letterSpacing: -1.5,
  },
  tagline: { color: colors.textDim, fontSize: 17 },
  buttons: { gap: 12, width: "100%", maxWidth: 420, alignSelf: "center" },
});
