import { TIERS } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import { colors, maxScale, radius, type } from "../../ui/theme.ts";
import { PLACEMENT_MATCHES, tierRange } from "./ratingChange.ts";
import { TierBadge } from "./TierBadge.tsx";

/** All ranks with their ratings. The app does not know the player's own rating outside a match yet. */
export function RankGuide() {
  return (
    <View style={styles.guide}>
      <View style={styles.heading}>
        <Text style={styles.title} accessibilityRole="header">
          Your rank
        </Text>
        <Text style={styles.note}>
          Play {PLACEMENT_MATCHES} ranked matches to get your rank. After that it follows your
          rating, up and down.
        </Text>
      </View>
      <View style={styles.tiers}>
        {TIERS.map((tier) => (
          <View
            key={tier.id}
            style={styles.tier}
            accessible
            accessibilityLabel={`${tier.name}: rating ${tierRange(tier)}`}
          >
            <TierBadge tier={tier} size={34} />
            {/* The range moves to its own line if large text leaves no room beside the name. */}
            <View style={styles.texts}>
              <Text style={styles.name} maxFontSizeMultiplier={maxScale.label}>
                {tier.name}
              </Text>
              <Text style={styles.range} maxFontSizeMultiplier={maxScale.label}>
                {tierRange(tier)}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  guide: { gap: 16 },
  heading: { gap: 8 },
  title: { ...type.title, color: colors.text },
  note: { color: colors.textDim, fontSize: 15, lineHeight: 21 },
  tiers: {
    gap: 14,
    padding: 18,
    borderRadius: radius.large,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  tier: { flexDirection: "row", alignItems: "center", gap: 14 },
  texts: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: 12,
  },
  name: { ...type.heading, color: colors.text },
  range: { ...type.body, color: colors.textDim, fontVariant: ["tabular-nums"] },
});
