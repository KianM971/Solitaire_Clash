import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { PressableScale } from "./PressableScale";
import { colors, maxScale, radius, type } from "./theme";

export type ItemState = "equipped" | "owned" | "locked";

interface ItemFrameProps {
  readonly name: string;
  readonly state: ItemState;
  /** Below the frame, so no state is shown by color alone: "Equipped", "Owned" or the price. */
  readonly note: ReactNode;
  /** The note for screen readers, for example "500 coins". */
  readonly noteLabel: string;
  readonly onPress: () => void;
  /** The art. For a locked item, already in grey. */
  readonly children: ReactNode;
}

/** `#RRGGBB` with no opacity, so a line fades out without turning grey on the way. */
const clear = (color: string) => `${color}00`;

const LINES: Record<ItemState, string> = {
  equipped: `linear-gradient(to bottom, #FFFFFF, ${colors.positive})`,
  owned: `linear-gradient(to bottom, ${clear(colors.ownedLine)} 25%, ${colors.ownedLine})`,
  locked: `linear-gradient(to bottom, ${clear(colors.lockedLine)} 25%, ${colors.lockedLine})`,
};

/** A square frame around something to collect. Meant for a sheet: its inside has that color. */
export function ItemFrame({ name, state, note, noteLabel, onPress, children }: ItemFrameProps) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={`${name}. ${noteLabel}`}
      accessibilityState={{ selected: state === "equipped" }}
      outerStyle={styles.cell}
      style={styles.content}
    >
      {/* React Native has no gradient borders: a filled frame with a smaller view on top of it. */}
      <View style={[styles.line, { backgroundImage: LINES[state] }]}>
        <View style={styles.inside}>{children}</View>
      </View>
      <View style={styles.texts}>
        <Text style={styles.name} maxFontSizeMultiplier={maxScale.large}>
          {name}
        </Text>
        {typeof note === "string" ? (
          <Text style={styles.note} maxFontSizeMultiplier={maxScale.large}>
            {note}
          </Text>
        ) : (
          note
        )}
      </View>
    </PressableScale>
  );
}

const LINE = 2;

const styles = StyleSheet.create({
  /** Two in a row, and a single one in the last row stays the same size. */
  cell: { flexBasis: "40%", flexGrow: 1, maxWidth: "48.5%" },
  content: { gap: 8 },
  line: {
    aspectRatio: 1,
    padding: LINE,
    borderRadius: radius.large,
    borderCurve: "continuous",
  },
  inside: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.large - LINE,
    borderCurve: "continuous",
    backgroundColor: colors.sheet,
    overflow: "hidden",
  },
  texts: { alignItems: "center", gap: 2 },
  name: { ...type.body, color: colors.text, textAlign: "center" },
  note: { ...type.small, color: colors.textDim, textAlign: "center" },
});
