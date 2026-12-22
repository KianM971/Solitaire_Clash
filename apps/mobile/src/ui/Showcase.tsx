import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "./Button";
import { Chip } from "./Chip";
import { CoinAmount } from "./CoinAmount";
import { FilterPills } from "./FilterPills";
import { ItemFrame } from "./ItemFrame";
import { RewardRow } from "./RewardRow";
import { RoundButton } from "./RoundButton";
import { Sheet } from "./Sheet";
import { Tile, TileGrid } from "./Tile";
import { colors, maxScale, modeColors, radius, space, type } from "./theme";

const PILLS = [
  { value: "all", label: "All" },
  { value: "owned", label: "Owned" },
  { value: "locked", label: "Locked" },
  { value: "long", label: "A long name, to scroll" },
] as const;

/** Every building block once, with made-up content. Reached from Settings in development. */
export function Showcase() {
  const [pill, setPill] = useState<(typeof PILLS)[number]["value"]>("all");
  const [coins, setCoins] = useState(150);
  const nothing = () => {};
  return (
    <Sheet
      title="New look"
      headerRight={<View style={[styles.dot, { backgroundColor: colors.warning }]} />}
    >
      <FilterPills options={PILLS} value={pill} onChange={setPill} />
      <TileGrid>
        <Tile label="Backs" icon={<Suit text="♠" />} onPress={nothing} />
        <Tile label="Rewards" icon={<Suit text="♦" />} onPress={nothing} badge="Reward ready" />
        <Tile label="Stats" icon={<Suit text="♣" />} onPress={nothing} />
        <Tile
          label="Tables"
          icon={<Suit text="♥" />}
          onPress={nothing}
          disabledReason="Coming soon"
        />
      </TileGrid>
      <View style={styles.items}>
        <ItemFrame
          name="Brass"
          state="equipped"
          note="Equipped"
          noteLabel="Equipped"
          onPress={nothing}
        >
          <View style={[styles.art, { backgroundColor: colors.cardBack }]} />
        </ItemFrame>
        <ItemFrame name="Felt" state="owned" note="Owned" noteLabel="Owned" onPress={nothing}>
          <View style={[styles.art, { backgroundColor: modeColors.timeLimit }]} />
        </ItemFrame>
        <ItemFrame
          name="Ivory"
          state="locked"
          note={<CoinAmount amount={500} size="small" />}
          noteLabel="500 coins"
          onPress={nothing}
        >
          <View style={[styles.art, { backgroundColor: colors.lockedArt }]} />
        </ItemFrame>
      </View>
      <View style={styles.rows}>
        <RewardRow
          title={<CoinAmount amount={coins} size="title" />}
          detail="Ready to claim"
          ready
          right={<Button label="Claim" kind="primary" onPress={() => setCoins(coins + 150)} />}
        />
        <RewardRow title="Tomorrow" detail="In 7 h 12 min" />
      </View>
      <View style={styles.chips}>
        <Chip color={modeColors.bestOf3} size={70} />
        <Chip color={modeColors.oneVsOne} size={112}>
          <Suit text="♠" />
        </Chip>
        <Chip color={modeColors.timeLimit} size={70} />
        <Chip color={modeColors.solo} size={50} />
      </View>
      <View style={styles.chips}>
        <RoundButton label="Example" onPress={nothing}>
          <Text style={styles.number} maxFontSizeMultiplier={maxScale.tight}>
            3
          </Text>
        </RoundButton>
        <Button label="Secondary" onPress={nothing} />
        <Button label="Disabled" onPress={nothing} disabled />
      </View>
      <Button label="Main button" kind="primary" onPress={nothing} />
    </Sheet>
  );
}

function Suit({ text }: { text: string }) {
  return (
    <Text style={styles.suit} allowFontScaling={false}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  dot: { width: 24, height: 24, borderRadius: 12 },
  items: { flexDirection: "row", flexWrap: "wrap", columnGap: space.gap, rowGap: 20 },
  art: { width: "44%", aspectRatio: 0.7, borderRadius: radius.small },
  rows: { gap: space.gap },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.gap,
    alignItems: "center",
    justifyContent: "center",
  },
  number: { ...type.heading, color: colors.text },
  suit: { color: colors.text, fontSize: 34, lineHeight: 40 },
});
