import { StyleSheet, Text, View } from "react-native";
import { colors } from "./theme";

/**
 * "Something to claim": a red dot on the top right corner of its parent, slightly outside it. The
 * parent must say so in its accessibility label, because this is only a picture.
 */
export function Badge() {
  return (
    <View
      style={styles.badge}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={styles.mark} allowFontScaling={false}>
        !
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: "absolute",
    top: -5,
    right: -5,
    zIndex: 1,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.badge,
    // Cuts it out of the tile below.
    boxShadow: `0 0 0 2px ${colors.sheet}`,
  },
  mark: { color: "white", fontSize: 13, lineHeight: 16, fontWeight: "700" },
});
