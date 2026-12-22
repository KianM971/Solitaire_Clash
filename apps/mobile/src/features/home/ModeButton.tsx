import { Pressable, StyleSheet, Text } from "react-native";
import { colors, radius } from "../../ui/theme";

interface ModeButtonProps {
  readonly title: string;
  readonly detail: string;
  readonly onPress: () => void;
  /** For the one mode the screen suggests. */
  readonly primary?: boolean;
  readonly disabled?: boolean;
}

/** A large button for a way to play, with a line on what it is. */
export function ModeButton({
  title,
  detail,
  onPress,
  primary = false,
  disabled = false,
}: ModeButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && styles.primary,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.title, primary && styles.onPrimary]}>{title}</Text>
      <Text style={[styles.detail, primary && styles.onPrimary]}>{detail}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 68,
    justifyContent: "center",
    gap: 2,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.large,
    backgroundColor: colors.surfaceRaised,
  },
  primary: { backgroundColor: colors.accent },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  title: { color: colors.text, fontSize: 18, fontWeight: "700" },
  detail: { color: colors.textDim, fontSize: 14 },
  onPrimary: { color: colors.onBright },
});
