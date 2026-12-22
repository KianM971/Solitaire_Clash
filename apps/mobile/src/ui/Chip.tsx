import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

interface ChipProps {
  readonly color: string;
  /** 112 when selected, 70 beside that, 50 at the edge. */
  readonly size: number;
  /** A symbol. White text on these colors is too weak, so names stand below the chip. */
  readonly children?: ReactNode;
}

/** A round playing chip with a lit rim. Only a picture: put it into something that can be pressed. */
export function Chip({ color, size, children }: ChipProps) {
  const rim = Math.max(1, size / 56);
  return (
    <View
      style={[
        styles.chip,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          boxShadow: [
            `inset 0 0 ${rim}px ${rim}px rgba(255,255,255,0.45)`,
            `inset 0 ${-rim}px ${rim * 3}px rgba(255,255,255,0.35)`,
            `inset 0 ${rim * 2}px ${rim * 6}px rgba(0,0,0,0.28)`,
          ].join(", "),
        },
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { alignItems: "center", justifyContent: "center" },
});
