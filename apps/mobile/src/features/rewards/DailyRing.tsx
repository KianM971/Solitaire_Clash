import { StyleSheet, Text, View } from "react-native";
import { useAccount } from "../../lib/accountHooks";
import { Badge } from "../../ui/Badge";
import { PressableScale } from "../../ui/PressableScale";
import { colors, maxScale, type } from "../../ui/theme";
import { canClaim, progressOf } from "./daily";

/** A ring with one part per day of the cycle, and today's day in it. Nothing without an account. */
export function DailyRing({ onPress }: { onPress: () => void }) {
  const daily = useAccount((state) => state.account?.daily ?? null);
  const ready = useAccount(canClaim);
  if (daily === null) return null;
  const { today, claimed, length } = progressOf(daily);
  const label = [
    `Daily reward. Day ${today} of ${length}`,
    ready ? "Reward ready to claim" : daily.claimable ? "Not claimed yet" : "Claimed today",
  ].join(". ");
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={label}
      outerStyle={styles.touch}
      style={styles.ring}
    >
      {daily.days.map((_, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts never change places.
          key={index}
          style={[
            styles.part,
            index < claimed && styles.claimed,
            {
              transform: [
                { rotate: `${((index + 0.5) * 360) / length}deg` },
                { translateY: -(SIZE - THICKNESS) / 2 },
              ],
            },
          ]}
        />
      ))}
      <Text style={styles.day} maxFontSizeMultiplier={maxScale.tight}>
        {today}
      </Text>
      {ready && <Badge />}
    </PressableScale>
  );
}

const SIZE = 40;
const THICKNESS = 4;
const PART_LENGTH = 13;

const styles = StyleSheet.create({
  touch: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  ring: { width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" },
  part: {
    position: "absolute",
    top: (SIZE - THICKNESS) / 2,
    left: (SIZE - PART_LENGTH) / 2,
    width: PART_LENGTH,
    height: THICKNESS,
    borderRadius: THICKNESS / 2,
    backgroundColor: colors.surfaceRaised,
  },
  claimed: { backgroundColor: colors.warning },
  day: { ...type.heading, color: colors.text, fontVariant: ["tabular-nums"] },
});
