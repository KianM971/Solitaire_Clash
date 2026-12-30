import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { PressableScale } from "./PressableScale";
import { colors, maxScale, type } from "./theme";

interface SheetHeaderProps {
  readonly title: string;
  readonly onBack: () => void;
  /** An optional control of about 24 points. */
  readonly right?: ReactNode;
}

/** The arrow and the control have equal room, so the title is in the middle. */
export function SheetHeader({ title, onBack, right }: SheetHeaderProps) {
  return (
    <View style={styles.header}>
      <PressableScale
        onPress={onBack}
        accessibilityLabel="Back"
        outerStyle={styles.side}
        style={{
          width: 42,
          height: 42,
          borderRadius: 21,
          backgroundColor: colors.primary,
          justifyContent: "center",
          boxShadow: "0 3px #bc9778",
        }}
      >
        <View style={styles.arrow} />
      </PressableScale>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={maxScale.large}>
        {title}
      </Text>
      <View style={[styles.side, styles.right]}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  side: { width: 44, height: 44, justifyContent: "center" },
  right: { alignItems: "flex-end" },
  arrow: {
    width: 12,
    height: 12,
    marginLeft: 14,
    borderLeftWidth: 3,
    borderBottomWidth: 2,
    borderColor: "#401d25",
    transform: [{ rotate: "45deg" }],
  },
  title: { ...type.title, flex: 1, color: colors.text, textAlign: "center" },
});
