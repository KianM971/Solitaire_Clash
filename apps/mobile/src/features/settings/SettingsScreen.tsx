import { useRouter } from "expo-router";
import { useEffect } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { haptic } from "../../lib/haptics";
import { useSettings } from "../../lib/settingsStorage";
import { playSound, preloadSounds } from "../../lib/sound";
import { Button } from "../../ui/Button";
import { colors, radius } from "../../ui/theme";

/** Turning something on gives a sample of it right away. */
export function SettingsScreen() {
  const router = useRouter();
  const { sound, haptics, change } = useSettings();
  useEffect(() => preloadSounds(), []);

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title} accessibilityRole="header">
          Settings
        </Text>
        <View style={styles.group}>
          <SettingRow
            label="Sound"
            detail="Always quiet while your phone is on silent."
            value={sound}
            onChange={(on) => {
              change("sound", on);
              playSound("foundation");
            }}
          />
          <View style={styles.line} />
          <SettingRow
            label="Vibration"
            detail="A small tap when you move a card."
            value={haptics}
            onChange={(on) => {
              change("haptics", on);
              haptic("foundation");
            }}
          />
        </View>
        {__DEV__ && (
          <Button label="Dev: show the welcome screen" onPress={() => router.push("/welcome")} />
        )}
      </ScrollView>
      <Button
        label="Done"
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />
    </SafeAreaView>
  );
}

interface SettingRowProps {
  readonly label: string;
  readonly detail: string;
  readonly value: boolean;
  readonly onChange: (value: boolean) => void;
}

function SettingRow({ label, detail, value, onChange }: SettingRowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.texts}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.surfaceRaised, true: colors.accent }}
        ios_backgroundColor={colors.surfaceRaised}
        accessibilityLabel={label}
        accessibilityHint={detail}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 24 },
  content: { gap: 24, paddingBottom: 24 },
  title: { color: colors.text, fontSize: 32, fontWeight: "800" },
  group: { borderRadius: radius.large, backgroundColor: colors.surface, paddingHorizontal: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 16 },
  texts: { flex: 1, gap: 4 },
  label: { color: colors.text, fontSize: 17, fontWeight: "600" },
  detail: { color: colors.textDim, fontSize: 14 },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
});
