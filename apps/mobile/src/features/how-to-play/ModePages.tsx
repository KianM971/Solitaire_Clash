import { useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../../ui/Button";

import { colors, MAX_CONTENT_WIDTH, maxScale, space, type } from "../../ui/theme";
import { MODE_PAGES } from "./modes";
import { StepHeader } from "./StepHeader";
import { useAnnouncement } from "./screenReader";

/** One short page for each mode. */
export function ModePages({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const page = MODE_PAGES[index];
  const soon = page?.comingSoon === true ? "Coming soon" : "";
  useAnnouncement([page?.name, soon, ...(page?.lines ?? [])].filter(Boolean).join(". "), index);
  if (page === undefined) return null;
  const last = index === MODE_PAGES.length - 1;

  return (
    <SafeAreaView style={styles.screen}>
      <StepHeader title={`Mode ${index + 1} of ${MODE_PAGES.length}`} onBack={onClose} />
      {/* A new page starts at the top again. */}
      <ScrollView key={index} contentContainerStyle={styles.content} alwaysBounceVertical={false}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Image
            style={{ width: 144, height: 174 }}
            resizeMode="contain"
            source={
              index % 2 === 0
                ? require("../../../assets/club/spades.png")
                : require("../../../assets/club/cool.png")
            }
          />
        </View>
        <View style={styles.heading}>
          <Text
            style={styles.name}
            maxFontSizeMultiplier={maxScale.large}
            accessibilityRole="header"
          >
            {page.name}
          </Text>
          {soon !== "" && (
            <Text style={styles.soon} maxFontSizeMultiplier={maxScale.label}>
              {soon}
            </Text>
          )}
        </View>
        <View style={styles.lines}>
          {page.lines.map((line) => (
            <Text key={line} style={styles.line}>
              {line}
            </Text>
          ))}
        </View>
      </ScrollView>
      <View style={styles.buttons}>
        <Button
          label={last ? "Done" : "Next"}
          kind="primary"
          onPress={last ? onClose : () => setIndex(index + 1)}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    backgroundImage: "radial-gradient(ellipse at 50% 30%, #793039,#140e10 75%)",
  },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
    paddingHorizontal: space.side,
    paddingVertical: 16,
  },
  mark: { color: "white", fontSize: 32, fontWeight: "500" },
  heading: { alignItems: "center", gap: 6 },
  name: { ...type.display, fontSize: 36, color: colors.text, textAlign: "center" },
  soon: { ...type.heading, color: colors.warning, textAlign: "center" },
  lines: { gap: 12 },
  line: { ...type.body, fontSize: 17, color: colors.textDim, textAlign: "center" },
  buttons: {
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    paddingHorizontal: space.side,
    paddingVertical: 12,
  },
});
