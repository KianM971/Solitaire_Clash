import { useEffect, useRef, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { COUNT_UP_MS, countUp } from "./countUp";
import { colors, maxScale, type } from "./theme";

interface CoinAmountProps {
  /** As the server sent it. This only shows it, and counts to it when it changes. */
  readonly amount: number;
  readonly size?: keyof typeof type;
}

/** A coin and a number. */
export function CoinAmount({ amount, size = "heading" }: CoinAmountProps) {
  const shown = useCountUp(amount);
  const coin = Math.round(type[size].fontSize * 0.8);
  return (
    <View style={styles.row} accessible accessibilityLabel={`${amount} coins`}>
      <Image
        source={require("../../assets/club/coins.png")}
        style={{ width: coin + 5, height: coin + 5 }}
      />
      <Text style={[type[size], styles.amount]} maxFontSizeMultiplier={maxScale.label}>
        {shown}
      </Text>
    </View>
  );
}

export function useCountUp(amount: number): number {
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState(amount);
  const latest = useRef(amount);
  latest.current = shown;

  useEffect(() => {
    const from = latest.current;
    if (from === amount) return;
    if (reduceMotion) {
      setShown(amount);
      return;
    }
    const startedAt = Date.now();
    let frame = 0;
    const step = () => {
      const elapsed = Date.now() - startedAt;
      setShown(countUp(from, amount, elapsed));
      if (elapsed < COUNT_UP_MS) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [amount, reduceMotion]);

  return shown;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6 },

  amount: { color: colors.text, fontVariant: ["tabular-nums"] },
});
