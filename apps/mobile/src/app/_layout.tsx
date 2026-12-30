import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { clubFonts } from "../features/home/club";
// First of all, because it brings back the guest name, whichever screen the app opens with.
import "../lib/accountHooks";
import { sheetOptions } from "../ui/Sheet";
import { colors } from "../ui/theme";

export default function RootLayout() {
  const [loaded, error] = useFonts(clubFonts);
  if (!loaded && !error) return null;
  return (
    <GestureHandlerRootView style={styles.root}>
      <Stack screenOptions={{ headerShown: false, contentStyle: styles.content }}>
        <Stack.Screen name="look" options={sheetOptions} />
        <Stack.Screen name="menu" options={sheetOptions} />
        <Stack.Screen name="rewards" options={sheetOptions} />
        <Stack.Screen name="customise/faces" options={sheetOptions} />
        <Stack.Screen name="customise/backs" options={sheetOptions} />
        <Stack.Screen name="customise/tables" options={sheetOptions} />
      </Stack>
      <StatusBar style="light" />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { backgroundColor: colors.background },
});
