import type { CosmeticSlot } from "@solitaire-clash/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { account, useAccount } from "../../lib/accountHooks";
import { useEquipped } from "../../lib/cosmeticsStorage";
import { Button } from "../../ui/Button";
import { FilterPills } from "../../ui/FilterPills";
import { PressableScale } from "../../ui/PressableScale";
import { colors, maxScale, type } from "../../ui/theme";
import { itemsFor, priceText, statusText } from "../customise/items";
import { type Portrait, portraits } from "../home/club";

const options = [
  { label: "Backs", value: "cardBack" },
  { label: "Tables", value: "table" },
  { label: "Avatars", value: "avatar" },
] as const;
const paths = {
  cardBack: "/customise/backs",
  table: "/customise/tables",
  cardFace: "/customise/faces",
} as const;
const collections = {
  cardBack: [
    { name: "Candy Kingdom", image: require("../../../assets/club/candy.png") },
    { name: "Midnight Casino", image: require("../../../assets/club/midnight.png") },
    { name: "Sakura Palace", image: require("../../../assets/club/sakura.png") },
    { name: "Winter Royals", image: require("../../../assets/club/winter.png") },
    { name: "Pirate’s Fortune", image: require("../../../assets/club/pirate.png") },
  ],
  table: [
    { name: "Royal Velvet", image: require("../../../assets/club/room-queen.png") },
    { name: "Throne Room", image: require("../../../assets/club/room-king.png") },
    { name: "Midnight Gold", image: require("../../../assets/club/room-ace.png") },
    { name: "Lucky Lounge", image: require("../../../assets/club/room-7.png") },
    { name: "Harbour Den", image: require("../../../assets/club/room-5.png") },
  ],
  cardFace: [],
};
interface Props {
  start: string | null;
  onDesigns: () => void;
  avatar: Portrait;
  onAvatar: (p: Portrait) => void;
}
interface Choice {
  name: string;
  image?: number;
  id?: string;
  portrait?: Portrait;
}
export function Vault({ avatar, onAvatar, start, onDesigns }: Props) {
  const [category, setCategory] = useState<CosmeticSlot | "avatar">(
    start === "avatar" ? "avatar" : "cardBack",
  );
  const [name, select] = useState<string | null>(start);
  const slot = category === "avatar" ? "cardBack" : category;
  const equipped = useEquipped(slot);
  const snapshot = useAccount((state) => state.account);
  const ownedItems = useAccount((state) => state.ownedItems);
  const connection = useAccount((state) => state.connection);
  const equipping = useAccount((state) => state.equipping);
  const router = useRouter();
  // With large text there is no room beside the picture.
  const stacked = useWindowDimensions().fontScale > 1.3;
  const items = itemsFor(slot, equipped, { account: snapshot, ownedItems });
  const choices: Choice[] =
    category === "avatar"
      ? portraits.map((p) => ({ name: p.label, image: p.source, portrait: p }))
      : [
          {
            name: slot === "table" ? "Club Room" : "Royal Flush",
            id: slot === "table" ? "table.black" : "back.brass",
            image:
              slot === "table"
                ? require("../../../assets/club/room-jack.png")
                : require("../../../assets/club/royal.png"),
          },
          ...collections[slot],
        ];
  const current =
    choices.find((c) => c.name === name) ??
    choices.find((c) => c.id === equipped || c.portrait === avatar) ??
    choices[0];
  if (!current) return null;
  const item = items.find((i) => i.itemId === current.id);
  const active = item?.state === "equipped" || current.portrait === avatar;
  const preview = !item && !current.portrait;
  const action = preview
    ? "Get"
    : active
      ? "In use"
      : item?.product
        ? `Get · ${priceText(item.product.price)}`
        : "Use";
  function picture(choice: Choice, size: number) {
    return (
      <Image
        source={choice.image}
        resizeMode={category === "avatar" ? "cover" : "contain"}
        style={{
          width: size * 0.8,
          height: size * 0.8,
          borderRadius: 14,
          backgroundColor: category === "avatar" ? "#ecd2ad" : undefined,
        }}
      />
    );
  }
  return (
    <>
      <Animated.View
        key={current.name}
        entering={FadeInDown.duration(240)}
        style={[styles.hero, stacked && styles.stacked]}
      >
        <View style={styles.art}>{picture(current, 155)}</View>
        <View style={stacked ? styles.below : styles.details}>
          <Text style={styles.name} maxFontSizeMultiplier={maxScale.large}>
            {current.name}
          </Text>
          <Text style={styles.note}>
            {category === "avatar"
              ? null
              : `${choices.filter((c) => c.id && items.some((i) => i.itemId === c.id && i.state !== "locked")).length} of ${choices.length} collected`}
          </Text>
          <Button
            label={action}
            disabled={active || (!current.portrait && equipping?.failure === null)}
            onPress={() => {
              if (preview) onDesigns();
              else if (current.portrait) onAvatar(current.portrait);
              else if (item?.product)
                router.push({ pathname: paths[slot], params: { item: item.itemId } });
              else if (item) {
                if (connection === "offline") account.refresh();
                else account.equip(slot, item.itemId);
              }
            }}
          />
        </View>
      </Animated.View>
      <FilterPills
        options={options}
        value={category}
        onChange={(value) => {
          select(null);
          setCategory(value);
        }}
      />
      {category !== "avatar" && statusText({ connection, equipping }) && (
        <Text style={styles.note}>{statusText({ connection, equipping })}</Text>
      )}
      <View style={styles.grid}>
        {choices.map((choice) => (
          <PressableScale
            key={choice.name}
            accessibilityState={{ selected: choice === current }}
            onPress={() => select(choice.name)}
            outerStyle={styles.cell}
            style={styles.tile}
          >
            <View style={[styles.picture, choice === current && styles.chosen]}>
              {picture(choice, 94)}
            </View>
            <Text
              style={styles.label}
              adjustsFontSizeToFit
              numberOfLines={2}
              maxFontSizeMultiplier={maxScale.tight}
            >
              {choice.name}
            </Text>
          </PressableScale>
        ))}
      </View>
    </>
  );
}
const styles = StyleSheet.create({
  hero: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 182 },
  stacked: { flexDirection: "column" },
  art: { width: "45%", alignItems: "center" },
  details: { flex: 1, gap: 12 },
  below: { alignSelf: "stretch", gap: 12 },
  name: { ...type.title, color: colors.text },
  note: { ...type.body, color: colors.textDim },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    backgroundColor: "#f9e8d4",
    paddingVertical: 16,
    paddingHorizontal: 6,
    borderRadius: 22,
    rowGap: 16,
    boxShadow: "0 5px #b58b6a",
  },
  cell: { width: "33.33%" },
  tile: { alignItems: "center", gap: 8 },
  picture: {
    alignItems: "center",
    justifyContent: "center",
    height: 98,
    width: "93%",
    borderWidth: 3,
    borderColor: "#bc9769",
    borderRadius: 18,
    backgroundColor: "#e2c9a8",
    overflow: "hidden",
  },
  chosen: { borderColor: "#b82c3b" },
  label: { ...type.small, color: "#241921", textAlign: "center", paddingHorizontal: 3 },
});
