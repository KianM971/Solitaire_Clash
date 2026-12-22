import type { PredictedState } from "@solitaire-clash/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { colors } from "../../ui/theme";
import { computeLayout } from "../board/layout";
import type { Spot } from "./practice";
import { spotRect } from "./spots";

const RING = 3;

interface HighlightProps {
  readonly view: PredictedState;
  readonly from: Spot;
  readonly to?: Spot | undefined;
  /** Until the cards have landed. */
  readonly delayMs: number;
}

/**
 * Rings on the board: solid around what to touch, dashed around where it goes. Lies exactly over
 * the board and lets every touch through.
 */
export function Highlight({ view, from, to, delayMs }: HighlightProps) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const layout = size && computeLayout(size.width, size.height);
  const rings = to === undefined ? [from] : [from, to];
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.layer]}
      onLayout={({ nativeEvent: { layout } }) =>
        setSize({ width: layout.width, height: layout.height })
      }
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {layout !== null &&
        rings.map((spot) => {
          const rect = spotRect(layout, view, spot);
          return (
            <Animated.View
              key={JSON.stringify(spot)}
              entering={FadeIn.delay(delayMs).duration(200)}
              style={[
                styles.ring,
                spot === to && styles.target,
                {
                  left: rect.x - RING,
                  top: rect.y - RING,
                  width: rect.width + 2 * RING,
                  height: rect.height + 2 * RING,
                  borderRadius: rect.width * 0.09 + RING,
                },
              ]}
            />
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { pointerEvents: "none" },
  ring: { position: "absolute", borderWidth: RING, borderColor: colors.positive },
  target: { borderStyle: "dashed" },
});
