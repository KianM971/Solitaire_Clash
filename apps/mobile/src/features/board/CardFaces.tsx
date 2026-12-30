import { type Card, isRed } from "@solitaire-clash/shared";
import { memo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useEquipped } from "../../lib/cosmeticsStorage";
import { rankLabel, suitSymbol } from "./cardFace";
import { cardRadius } from "./layout";
import { backLook, faceLook, lockedBack, lockedFace } from "./looks";

interface FaceProps {
  readonly width: number;
  readonly height: number;
  /** Shows this cosmetic instead of the equipped one, for previews. */
  readonly itemId?: string;
  /** In grey, for a preview of something the player does not have. Never on the board. */
  readonly locked?: boolean;
}

/** The face of a card, drawn with plain views and text. */
export const CardFront = memo(function CardFront({
  card,
  width,
  itemId,
  locked = false,
}: FaceProps & { card: Card }) {
  const equipped = useEquipped("cardFace");
  const itsLook = faceLook(itemId ?? equipped);
  const look = locked ? lockedFace(itsLook) : itsLook;
  const color = isRed(card.suit) ? look.red : look.black;
  const corner = Math.round(width * (card.rank === 10 ? 0.34 : 0.41));
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        styles.front,
        { borderRadius: cardRadius(width), backgroundColor: look.paper, borderColor: look.edge },
      ]}
    >
      <View style={[styles.corner, { left: width * 0.07, top: width * 0.03 }]}>
        <Text
          allowFontScaling={false}
          style={[styles.rank, { color, fontSize: corner, fontFamily: look.rankFont }]}
        >
          {rankLabel(card.rank)}
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.suit, { color, fontSize: width * 0.26, marginLeft: width * 0.02 }]}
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

/**
 * The back of a card. Every face-down card looks the same, so it gives nothing away: it must never
 * depend on the card, its place or the time.
 */
export const CardBack = memo(function CardBack({
  width,
  height,
  itemId,
  locked = false,
}: FaceProps) {
  const equipped = useEquipped("cardBack");
  const itsLook = backLook(itemId ?? equipped);
  const look = locked ? lockedBack(itsLook) : itsLook;
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: cardRadius(width), overflow: "hidden", backgroundColor: look.fill },
      ]}
    >
      <Image source={look.image} resizeMode="stretch" fadeDuration={0} style={{ width, height }} />
    </View>
  );
});

const styles = StyleSheet.create({
  front: {
    boxShadow: "0 2px 3px #0004",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  corner: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
  },
  rank: {
    fontFamily: "FredokaBold",
    letterSpacing: -1,
  },
  suit: {
    fontWeight: "600",
  },
  center: {
    position: "absolute",
  },
});
