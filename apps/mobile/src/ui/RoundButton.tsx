import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { PressableScale } from "./PressableScale";
import { colors } from "./theme";

interface RoundButtonProps {
  /** For screen readers: the button itself shows only a picture or a number. */
  readonly label: string;
  readonly onPress: () => void;
  readonly children: ReactNode;
}

/** 40 points to see, 44 to touch. */
export function RoundButton({ label, onPress, children }: RoundButtonProps) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={label} outerStyle={styles.touch}>
      <View style={styles.circle}>{children}</View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  touch: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
});
