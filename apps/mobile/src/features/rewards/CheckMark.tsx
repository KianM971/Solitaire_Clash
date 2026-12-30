import { StyleSheet, View } from "react-native";
import { colors } from "../../ui/theme";

/** "Claimed". Only a picture: say it in words as well. */
export function CheckMark({ size }: { size: number }) {
  return (
    <View style={[styles.box, { width: size, height: size }]}>
      <View
        style={[
          styles.mark,
          { width: size * 0.42, height: size * 0.78, borderWidth: Math.max(2, size / 9) },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center" },
  mark: {
    borderColor: colors.positive,
    borderTopColor: "transparent",
    borderLeftColor: "transparent",
    transform: [{ rotate: "45deg" }],
  },
});
