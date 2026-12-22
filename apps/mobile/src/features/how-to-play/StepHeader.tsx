import { StyleSheet, Text, View } from "react-native";
import { PressableScale } from "../../ui/PressableScale";
import { colors, maxScale, type } from "../../ui/theme";

interface StepHeaderProps {
  readonly title?: string;
  readonly onBack?: (() => void) | undefined;
  readonly onSkip?: (() => void) | undefined;
}

/** Where the player is, and the way out: always in the same corner, one tap. */
export function StepHeader({ title, onBack, onSkip }: StepHeaderProps) {
  return (
    <View style={styles.header}>
      <View style={styles.side}>
        {onBack !== undefined && <HeaderButton label="Close" onPress={onBack} />}
      </View>
      <Text style={styles.title} maxFontSizeMultiplier={maxScale.tight}>
        {title}
      </Text>
      <View style={[styles.side, styles.right]}>
        {onSkip !== undefined && <HeaderButton label="Skip" onPress={onSkip} />}
      </View>
    </View>
  );
}

function HeaderButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} style={styles.button}>
      <Text style={styles.label} maxFontSizeMultiplier={maxScale.tight}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8 },
  side: { flex: 1, minHeight: 44, alignItems: "flex-start" },
  right: { alignItems: "flex-end" },
  title: { ...type.small, color: colors.textDim, fontVariant: ["tabular-nums"] },
  button: { minWidth: 56, minHeight: 44, paddingHorizontal: 8, justifyContent: "center" },
  label: { ...type.heading, color: colors.text, textAlign: "center" },
});
