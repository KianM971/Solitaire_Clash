import type { BalanceChange } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { CoinAmount } from "../../ui/CoinAmount.tsx";
import { colors, maxScale, radius, type } from "../../ui/theme.ts";
import { useAnnouncement } from "../how-to-play/screenReader.ts";
import { rewardText } from "./format.ts";

/**
 * What the server paid for the match. It can come at any time after the result, or never, so its
 * place is always kept free: nothing moves under the player's finger when it appears.
 */
export function MatchReward({ changes }: { changes: readonly BalanceChange[] }) {
  const spoken = changes.length === 0 ? "" : `Reward: ${changes.map(rewardText).join(", ")}`;
  useAnnouncement(spoken, "reward");
  return (
    <View style={styles.place}>
      {/* As high as the reward, also with large text. */}
      <View style={[styles.box, styles.hidden]} accessibilityElementsHidden aria-hidden>
        <Label text=" " />
        <Amount text=" " />
      </View>
      {changes.length > 0 && (
        // With Reduce Motion it is there at once.
        <Animated.View
          entering={FadeIn.duration(250)}
          style={styles.reward}
          accessible
          accessibilityLabel={spoken}
        >
          <View style={styles.box}>
            <Label text="Reward" />
            <View style={styles.amounts}>
              {changes.map((change, index) => {
                const key = `${index}-${change.currency}`;
                return change.currency === "coins" ? (
                  <CoinAmount key={key} amount={change.amount} />
                ) : (
                  <Amount key={key} text={rewardText(change)} />
                );
              })}
            </View>
          </View>
        </Animated.View>
      )}
    </View>
  );
}

function Label({ text }: { text: string }) {
  return (
    <Text style={styles.label} maxFontSizeMultiplier={maxScale.tight}>
      {text}
    </Text>
  );
}

function Amount({ text }: { text: string }) {
  return (
    <Text style={styles.amount} maxFontSizeMultiplier={maxScale.label}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  place: { alignSelf: "stretch", alignItems: "center" },
  hidden: { opacity: 0 },
  // Does not count for the layout, however much there is to show.
  reward: { position: "absolute", top: 0, left: 0, right: 0, alignItems: "center" },
  box: {
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: radius.large,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.sheet,
  },
  label: { ...type.small, color: colors.textDim },
  amounts: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 16 },
  amount: { ...type.heading, color: colors.text, fontVariant: ["tabular-nums"] },
});
