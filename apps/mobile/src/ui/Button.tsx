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
      style={[
        styles.button,
        inBar && { paddingHorizontal: 10 },
        kind !== "plain" && styles[kind],
        disabled && styles.disabled,
      ]}
    >
      <Text
        style={[
          styles.label,
          kind === "secondary" && { color: colors.onBright },
          kind === "primary" && styles.primaryLabel,
        ]}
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
    borderRadius: 14,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: "#ad293c", boxShadow: "0 4px #661426,inset 0 1px #d86469" },
  secondary: { backgroundColor: colors.primary, boxShadow: "0 3px #ae957a" },
  disabled: { opacity: 0.45 },
  label: { ...type.heading, color: colors.text, textAlign: "center" },
  primaryLabel: { color: "#fff3dd", fontFamily: "LilitaOne", fontSize: 20 },
});
