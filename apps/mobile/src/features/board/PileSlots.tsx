import { SUITS } from "@solitaire-clash/shared";
import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors } from "../../ui/theme";
import { suitSymbol } from "./cardFace";
import {
  type BoardLayout,
  columnSlotRect,
  foundationRect,
  type Rect,
  stockRect,
  wasteRect,
} from "./layout";

/** The empty pile outlines under the cards. Purely decorative: touches go to the cards. */
export const PileSlots = memo(function PileSlots({
  layout,
  canRecycle,
}: {
  layout: BoardLayout;
  canRecycle: boolean;
}) {
  const font = Math.round(layout.cardWidth * 0.5);
  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}>
      {SUITS.map((suit) => (
        <Slot key={suit} rect={foundationRect(layout, suit)} label={suitSymbol(suit)} font={font} />
      ))}
      <Slot rect={wasteRect(layout)} font={font} />
      <Slot rect={stockRect(layout)} label={canRecycle ? "\u21BB" : undefined} font={font} />
      {layout.columnX.map((x, column) => (
        <Slot key={x} rect={columnSlotRect(layout, column)} font={font} />
      ))}
    </View>
  );
});

function Slot({ rect, label, font }: { rect: Rect; label?: string | undefined; font: number }) {
  return (
    <View
      style={[
        styles.slot,
        {
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
          borderRadius: rect.width * 0.09,
        },
      ]}
    >
      {label !== undefined && (
        <Text allowFontScaling={false} style={[styles.label, { fontSize: font }]}>
          {label}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    position: "absolute",
    borderWidth: 1.5,
    borderColor: colors.slot,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    color: colors.slotText,
  },
});
