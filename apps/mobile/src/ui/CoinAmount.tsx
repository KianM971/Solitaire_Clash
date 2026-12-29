import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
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
      <View style={[styles.coin, { width: coin, height: coin, borderRadius: coin / 2 }]} />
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
  coin: {
    backgroundColor: colors.warning,
    boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,0.45), inset 0 -2px 3px rgba(90,50,0,0.45)",
  },
  amount: { color: colors.text, fontVariant: ["tabular-nums"] },
});
