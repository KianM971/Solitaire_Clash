import { SUITS } from "@solitaire-clash/shared";
import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useEquipped } from "../../lib/cosmeticsStorage";
import { suitSymbol } from "./cardFace";
import {
  type BoardLayout,
  cardRadius,
  columnSlotRect,
  foundationRect,
  type Rect,
  stockRect,
  wasteRect,
} from "./layout";
import { tableLook } from "./looks";

/** The empty pile outlines under the cards. Purely decorative: touches go to the cards. */
export const PileSlots = memo(function PileSlots({
  layout,
  canRecycle,
}: {
  layout: BoardLayout;
  canRecycle: boolean;
}) {
  const color = tableLook(useEquipped("table")).slot;
  const font = Math.round(layout.cardWidth * 0.5);
  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}>
      {SUITS.map((suit) => (
        <Slot
          key={suit}
          rect={foundationRect(layout, suit)}
          label={suitSymbol(suit)}
          font={font}
          color={color}
        />
      ))}
      <Slot rect={wasteRect(layout)} font={font} color={color} />
      <Slot
        rect={stockRect(layout)}
        label={canRecycle ? "\u21BB" : undefined}
        font={font}
        color={color}
      />
      {layout.columnX.map((x, column) => (
        <Slot key={x} rect={columnSlotRect(layout, column)} font={font} color={color} />
      ))}
    </View>
  );
});

interface SlotProps {
  readonly rect: Rect;
  readonly label?: string | undefined;
  readonly font: number;
  readonly color: string;
}

function Slot({ rect, label, font, color }: SlotProps) {
  return (
    <View
      style={[
        styles.slot,
        {
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
          borderRadius: cardRadius(rect.width),
          borderColor: color,
        },
      ]}
    >
      {label !== undefined && (
        <Text allowFontScaling={false} style={{ color, fontSize: font }}>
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
    alignItems: "center",
    justifyContent: "center",
  },
});
