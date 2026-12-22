import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Badge } from "./Badge";
import { PressableScale } from "./PressableScale";
import { colors, maxScale, radius, space, tileFill, type } from "./theme";

interface TileProps {
  readonly label: string;
  /** A picture of about 40 points. Decoration: the label says what the tile is. */
  readonly icon: ReactNode;
  readonly onPress: () => void;
  /** Shows a red dot. The text is for screen readers, for example "Reward ready". */
  readonly badge?: string;
  /** Turns the tile off and says why, for example "Coming soon". */
  readonly disabledReason?: string;
}

/** A large button in a two-column grid. Put several into a `TileGrid`. */
export function Tile({ label, icon, onPress, badge, disabledReason }: TileProps) {
  const disabled = disabledReason !== undefined;
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={[label, badge, disabledReason].filter(Boolean).join(". ")}
      outerStyle={styles.cell}
      style={styles.fill}
    >
      <View style={[styles.tile, disabled && styles.disabled]}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {icon}
        </View>
        <Text style={styles.label} maxFontSizeMultiplier={maxScale.large}>
          {label}
        </Text>
        {disabled && (
          <Text style={styles.reason} maxFontSizeMultiplier={maxScale.large}>
            {disabledReason}
          </Text>
        )}
      </View>
      {badge !== undefined && <Badge />}
    </PressableScale>
  );
}

/** Two in a row, sharing the width. */
export function TileGrid({ children }: { children: ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.gap },
  /** Two in a row, and a single one in the last row stays the same size. */
  cell: { flexBasis: "40%", flexGrow: 1, maxWidth: "48.5%" },
  fill: { flexGrow: 1 },
  tile: {
    flexGrow: 1,
    minHeight: 130,
    padding: 14,
    gap: 12,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.large,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundImage: tileFill,
  },
  disabled: { opacity: 0.45 },
  label: { ...type.heading, color: colors.text, textAlign: "center" },
  reason: { ...type.small, color: colors.text, textAlign: "center", marginTop: -8 },
});
