import type { Card } from "@solitaire-clash/shared";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { colors } from "../../ui/theme";
import { CardFront } from "../board/CardFaces";

/** Decoration only, never cards from a real deal. */
const HAND: readonly Card[] = [
  { suit: "spades", rank: 13 },
  { suit: "hearts", rank: 12 },
  { suit: "clubs", rank: 11 },
];
const ANGLES = [-14, 0, 14];
const CARD_RATIO = 1.42;

/**
 * The idea of the game in one picture: two players hold exactly the same cards. The bars are in the
 * colors that stand for you and your opponent in a match.
 */
export function TwinHands() {
  const { width, height } = useWindowDimensions();
  // Also limited by the height, so the buttons stay on the screen of a small phone.
  const cardWidth = Math.round(Math.min(width * 0.19, height * 0.1, 110));
  return (
    <View
      style={[styles.hands, { gap: cardWidth * 0.4 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Hand cardWidth={cardWidth} color={colors.accent} />
      <Hand cardWidth={cardWidth} color={colors.opponent} />
    </View>
  );
}

function Hand({ cardWidth, color }: { cardWidth: number; color: string }) {
  const cardHeight = cardWidth * CARD_RATIO;
  const step = cardWidth * 0.5;
  return (
    <View style={styles.hand}>
      <View style={{ width: cardWidth + 2 * step, height: cardHeight * 1.12 }}>
        {HAND.map((card, index) => (
          // Both hands are dealt at the same moment, like in a match. The outer view animates, so
          // the entering animation does not replace the card's own angle.
          <Animated.View
            key={card.suit}
            entering={FadeInDown.delay(80 + index * 90).duration(320)}
            style={[styles.card, { left: index * step }]}
          >
            <View
              style={{
                width: cardWidth,
                height: cardHeight,
                transform: [
                  { translateY: index === 1 ? 0 : cardHeight * 0.07 },
                  { rotate: `${ANGLES[index]}deg` },
                ],
              }}
            >
              <CardFront card={card} width={cardWidth} height={cardHeight} />
            </View>
          </Animated.View>
        ))}
      </View>
      <View style={[styles.bar, { width: cardWidth, backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  hands: { flexDirection: "row", justifyContent: "center" },
  hand: { alignItems: "center", gap: 14 },
  card: { position: "absolute", top: 0 },
  bar: { height: 4, borderRadius: 2 },
});
