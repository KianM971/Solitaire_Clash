import { type Card, isRed } from "@solitaire-clash/shared";
import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors } from "../../ui/theme";
import { rankLabel, suitSymbol } from "./cardFace";

interface FaceProps {
  readonly width: number;
  readonly height: number;
}

/** The face of a card, drawn with plain views and text. */
export const CardFront = memo(function CardFront({ card, width }: FaceProps & { card: Card }) {
  const color = isRed(card.suit) ? colors.suitRed : colors.suitBlack;
  const corner = Math.round(width * 0.34);
  return (
    <View style={[StyleSheet.absoluteFill, styles.front, { borderRadius: width * 0.09 }]}>
      <View style={[styles.corner, { left: width * 0.07, top: width * 0.03 }]}>
        <Text allowFontScaling={false} style={[styles.rank, { color, fontSize: corner }]}>
          {rankLabel(card.rank)}
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.suit, { color, fontSize: corner * 0.78, marginLeft: width * 0.02 }]}
        >
          {suitSymbol(card.suit)}
        </Text>
      </View>
      <Text
        allowFontScaling={false}
        style={[
          styles.center,
          { color, fontSize: width * 0.56, bottom: width * 0.06, right: width * 0.08 },
        ]}
      >
        {suitSymbol(card.suit)}
      </Text>
    </View>
  );
});

/** The back of a card. Every face-down card looks the same, so it gives nothing away. */
export const CardBack = memo(function CardBack({ width }: FaceProps) {
  const inset = Math.max(2, Math.round(width * 0.07));
  return (
    <View style={[StyleSheet.absoluteFill, styles.back, { borderRadius: width * 0.09 }]}>
      <View
        style={[styles.backInner, { margin: inset, borderRadius: width * 0.06, borderWidth: 1 }]}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  front: {
    backgroundColor: colors.cardFace,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardEdge,
    overflow: "hidden",
  },
  corner: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
  },
  rank: {
    fontWeight: "700",
    letterSpacing: -1,
  },
  suit: {
    fontWeight: "600",
  },
  center: {
    position: "absolute",
  },
  back: {
    backgroundColor: colors.cardBack,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.cardEdge,
  },
  backInner: {
    flex: 1,
    borderColor: colors.cardBackLine,
    backgroundColor: colors.cardBackInner,
  },
});
