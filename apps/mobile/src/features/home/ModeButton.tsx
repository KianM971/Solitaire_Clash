import { StyleSheet, Text } from "react-native";
import { PressableScale } from "../../ui/PressableScale";
import { colors, radius, type } from "../../ui/theme";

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
    <PressableScale
      accessibilityLabel={`${title}. ${detail}`}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, primary && styles.primary, disabled && styles.disabled]}
    >
      <Text style={[styles.title, primary && styles.onPrimary]}>{title}</Text>
      <Text style={[styles.detail, primary && styles.onPrimary]}>{detail}</Text>
    </PressableScale>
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
    borderCurve: "continuous",
    backgroundColor: colors.surfaceRaised,
  },
  primary: { backgroundColor: colors.primary },
  disabled: { opacity: 0.45 },
  title: { ...type.heading, color: colors.text },
  detail: { ...type.body, color: colors.textDim },
  onPrimary: { color: colors.onBright },
});
