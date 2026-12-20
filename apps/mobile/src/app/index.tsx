import { type Href, useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Solitaire Clash</Text>
      <View style={styles.buttons}>
        <HomeButton label="Play" href="/play" primary />
        <HomeButton label="Find a match" href="/match" />
        <HomeButton label="Invite a friend" href="/invite" />
      </View>
    </View>
  );
}

// Navigates with router.push rather than <Link asChild>: Link's asChild drops a Pressable's
// function style, which left the button white on white.
function HomeButton({
  label,
  href,
  primary = false,
}: {
  label: string;
  href: Href;
  primary?: boolean;
}) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(href)}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primary : styles.secondary,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.label, primary ? styles.primaryLabel : styles.secondaryLabel]}>
        {label}
      </Text>
    </Pressable>
  );
}

const GREEN = "#0E6B4A";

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
  buttons: {
    gap: 16,
  },
  button: {
    minWidth: 220,
    minHeight: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  primary: {
    backgroundColor: GREEN,
  },
  secondary: {
    borderWidth: 2,
    borderColor: GREEN,
    backgroundColor: "#fff",
  },
  pressed: {
    opacity: 0.75,
  },
  label: {
    fontSize: 20,
    fontWeight: "700",
  },
  primaryLabel: {
    color: "#fff",
  },
  secondaryLabel: {
    color: GREEN,
  },
});
