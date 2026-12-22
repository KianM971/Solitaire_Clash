import { StyleSheet, Text } from "react-native";
import { PressableScale } from "./PressableScale";
import { colors, maxScale, type } from "./theme";

export interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  /** `primary` for the one main action on a screen, `plain` for text only (Cancel, Close). */
  readonly kind?: "primary" | "secondary" | "plain";
  readonly disabled?: boolean;
  /** In the bar below the board, where up to three buttons share the width. */
  readonly inBar?: boolean;
}

/** The app's button. At least 48 points high, so it is easy to hit with a thumb. */
export function Button({
  label,
  onPress,
  kind = "secondary",
  disabled = false,
  inBar = false,
}: ButtonProps) {
  return (
    <PressableScale
      disabled={disabled}
      onPress={onPress}
      withHaptic={false}
      style={[styles.button, kind !== "plain" && styles[kind], disabled && styles.disabled]}
    >
      <Text
        style={[styles.label, kind === "primary" && styles.primaryLabel]}
        maxFontSizeMultiplier={inBar ? maxScale.bar : maxScale.label}
      >
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    minWidth: 76,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 24,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.surfaceRaised },
  disabled: { opacity: 0.45 },
  label: { ...type.heading, color: colors.text, textAlign: "center" },
  primaryLabel: { color: colors.onBright },
});
