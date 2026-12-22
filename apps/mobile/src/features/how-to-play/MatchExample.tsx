import { DECK_SIZE } from "@solitaire-clash/shared";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, MAX_CONTENT_WIDTH, maxScale, radius, type } from "../../ui/theme";
import { OpponentBoardShape } from "../match/OpponentBoardShape";

/** Any believable moment of a match. */
const EXAMPLE = {
  clock: "4:32",
  board: { foundationCount: 9, faceDownCounts: [0, 0, 1, 2, 3, 3, 5] },
} as const;

/**
 * What a match shows above the board. A picture with an "Example" label, not a live opponent: there
 * is nobody on the other side of the practice.
 */
export function MatchExample({ part }: { part: "opponent" | "clock" }) {
  return part === "opponent" ? <Opponent /> : <ClockAndCoins />;
}

function Opponent() {
  const { foundationCount } = EXAMPLE.board;
  return (
    <Frame
      label={`Example of an opponent's progress: ${foundationCount} of ${DECK_SIZE} cards on the foundations`}
    >
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text style={styles.name} maxFontSizeMultiplier={maxScale.tight}>
            Opponent
          </Text>
          <ExampleTag />
        </View>
        <View style={styles.bar}>
          <View style={[styles.fill, { width: `${(foundationCount / DECK_SIZE) * 100}%` }]} />
        </View>
        <Text style={styles.meta} maxFontSizeMultiplier={maxScale.tight}>
          {foundationCount} / {DECK_SIZE} on foundations
        </Text>
      </View>
      <OpponentBoardShape board={EXAMPLE.board} />
    </Frame>
  );
}

function ClockAndCoins() {
  return (
    <Frame label="Example of a match clock and of coins as a reward">
      <View style={styles.half}>
        <Text style={styles.meta} maxFontSizeMultiplier={maxScale.tight}>
          Time left
        </Text>
        <Text style={styles.clock} maxFontSizeMultiplier={maxScale.tight}>
          {EXAMPLE.clock}
        </Text>
      </View>
      <ExampleTag />
      {/* No number: the server decides what a match pays. */}
      <View style={styles.half}>
        <Text style={styles.meta} maxFontSizeMultiplier={maxScale.tight}>
          Reward
        </Text>
        <View style={styles.coins}>
          <View style={styles.coin} />
          <Text style={styles.name} maxFontSizeMultiplier={maxScale.tight}>
            Coins
          </Text>
        </View>
      </View>
    </Frame>
  );
}

function Frame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.frame} accessible accessibilityLabel={label}>
      {children}
    </View>
  );
}

function ExampleTag() {
  return (
    <Text style={styles.tag} maxFontSizeMultiplier={maxScale.tight}>
      EXAMPLE
    </Text>
  );
}

const styles = StyleSheet.create({
  /** The same green ring as on the board. */
  frame: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 72,
    padding: 10,
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    borderRadius: radius.medium,
    borderWidth: 3,
    borderColor: colors.positive,
    backgroundColor: colors.surface,
  },
  info: { flex: 1, gap: 3 },
  nameRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  name: { ...type.body, fontWeight: "500", color: colors.text },
  tag: {
    ...type.small,
    fontSize: 10,
    color: colors.onBright,
    backgroundColor: colors.warning,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  meta: { color: colors.textDim, fontSize: 11 },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceRaised, overflow: "hidden" },
  fill: { height: 8, backgroundColor: colors.opponent },
  half: { flex: 1, alignItems: "center", gap: 2 },
  clock: { fontSize: 22, fontWeight: "500", color: colors.text, fontVariant: ["tabular-nums"] },
  coins: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 26 },
  coin: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.warning,
    boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,0.45), inset 0 -2px 3px rgba(90,50,0,0.45)",
  },
});
