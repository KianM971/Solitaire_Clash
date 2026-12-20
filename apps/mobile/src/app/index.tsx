import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Solitaire Clash</Text>
      <Link href="/play" asChild>
        <Pressable
          accessibilityRole="button"
          style={({ pressed }) => [styles.play, pressed && styles.pressed]}
        >
          <Text style={styles.playLabel}>Play</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 32,
    backgroundColor: "#fff",
  },
  title: {
    fontSize: 24,
    fontWeight: "600",
  },
  play: {
    minWidth: 200,
    minHeight: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0E6B4A",
  },
  pressed: {
    opacity: 0.75,
  },
  playLabel: {
    color: "#fff",
    fontSize: 20,
    fontWeight: "700",
  },
});
