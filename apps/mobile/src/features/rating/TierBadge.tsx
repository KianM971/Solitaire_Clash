import type { Tier } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import { suitSymbol } from "../board/cardFace.ts";
import { TIER_ART } from "./art.ts";

/** A small shield with a suit. A picture only: always put the tier's name in text next to it. */
export function TierBadge({ tier, size }: { tier: Tier; size: number }) {
  const { suit, fill, ink, edge = ink } = TIER_ART[tier.id];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.shield,
        {
          width: size * 0.86,
          height: size,
          borderWidth: Math.max(1.5, size / 22),
          borderTopLeftRadius: size * 0.16,
          borderTopRightRadius: size * 0.16,
          borderBottomLeftRadius: size * 0.43,
          borderBottomRightRadius: size * 0.43,
          backgroundColor: fill,
          borderColor: edge,
        },
      ]}
    >
      <Text
        allowFontScaling={false}
        style={{ color: ink, fontSize: size * 0.62, lineHeight: size * 0.8 }}
      >
        {suitSymbol(suit)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  shield: { alignItems: "center", justifyContent: "center" },
});
