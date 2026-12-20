import { StyleSheet, Text, View } from "react-native";

// Loads the shared contract package so Metro and tsc prove the workspace link works.
// Replace with real imports once /packages/shared exports the rules engine.
import "@solitaire-clash/shared";

export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Solitaire Clash</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  title: {
    fontSize: 24,
    fontWeight: "600",
  },
});
