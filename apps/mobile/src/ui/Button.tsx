import { Pressable, StyleSheet, Text } from "react-native";
import { colors, radius } from "./theme";

export interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  /** `primary` for the one main action on a screen, `plain` for text only (Cancel, Close). */
  readonly kind?: "primary" | "secondary" | "plain";
  readonly disabled?: boolean;
}

/** The app's button. At least 48 points high, so it is easy to hit with a thumb. */
export function Button({ label, onPress, kind = "secondary", disabled = false }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind !== "plain" && styles[kind],
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.label, kind === "primary" && styles.primaryLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    minWidth: 76,
    paddingHorizontal: 18,
    borderRadius: radius.medium,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.surfaceRaised },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.35 },
  label: { color: colors.text, fontSize: 16, fontWeight: "600" },
  primaryLabel: { color: colors.onBright, fontWeight: "700" },
});
