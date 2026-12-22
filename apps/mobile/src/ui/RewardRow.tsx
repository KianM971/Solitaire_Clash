import type { ReactNode } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Badge } from "./Badge";
import { colors, maxScale, radius, tileFill, type } from "./theme";

interface RewardRowProps {
  readonly title: ReactNode;
  readonly detail: string;
  /** On the right: a picture or a button such as "Claim". */
  readonly right?: ReactNode;
  /** Ready to claim: a red dot, and the detail in green. The detail must say so in words. */
  readonly ready?: boolean;
}

/** A wide row for something the player gets. */
export function RewardRow({ title, detail, right, ready = false }: RewardRowProps) {
  // With large text there is no room side by side.
  const stacked = useWindowDimensions().fontScale > 1.5;
  return (
    <View>
      <View style={[styles.row, stacked && styles.stacked]}>
        <View style={[styles.texts, !stacked && styles.beside]}>
          {typeof title === "string" ? (
            <Text style={styles.title} maxFontSizeMultiplier={maxScale.label}>
              {title}
            </Text>
          ) : (
            title
          )}
          <Text style={[styles.detail, ready && styles.ready]}>{detail}</Text>
        </View>
        {right}
      </View>
      {ready && <Badge />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 118,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 26,
    paddingVertical: 18,
    borderRadius: radius.large,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundImage: tileFill,
  },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  texts: { gap: 4 },
  beside: { flex: 1 },
  title: { ...type.title, color: colors.text },
  detail: { ...type.body, color: colors.textDim },
  ready: { color: colors.positive },
});
