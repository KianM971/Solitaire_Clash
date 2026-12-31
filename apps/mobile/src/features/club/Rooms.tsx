import { useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { PressableScale } from "../../ui/PressableScale";
import { SheetHeader } from "../../ui/SheetHeader";
import { colors, maxScale, type } from "../../ui/theme";

const badges = [
  require("../../../assets/club/badge-14.png"),
  require("../../../assets/club/badge-13.png"),
  require("../../../assets/club/badge-12.png"),
  require("../../../assets/club/badge-11.png"),
  require("../../../assets/club/badge-10.png"),
  require("../../../assets/club/badge-9.png"),
  require("../../../assets/club/badge-8.png"),
  require("../../../assets/club/badge-7.png"),
  require("../../../assets/club/badge-6.png"),
  require("../../../assets/club/badge-5.png"),
  require("../../../assets/club/badge-4.png"),
  require("../../../assets/club/badge-3.png"),
  require("../../../assets/club/badge-2.png"),
];
const labels = [
  "Ace",
  "King",
  "Queen",
  "Jack",
  "Ten",
  "Nine",
  "Eight",
  "Seven",
  "Six",
  "Five",
  "Four",
  "Three",
  "Two",
];
const rooms = [
  { name: "Midnight Gold", rank: "A", image: require("../../../assets/club/rank-14.png") },
  { name: "Throne Room", rank: "K", image: require("../../../assets/club/rank-13.png") },
  { name: "Royal Velvet", rank: "Q", image: require("../../../assets/club/rank-12.png") },
  { name: "Club Room", rank: "J", image: require("../../../assets/club/rank-11.png") },
  { name: "Green Felt", rank: "10", image: require("../../../assets/club/rank-10.png") },
  { name: "Indigo Salon", rank: "9", image: require("../../../assets/club/rank-9.png") },
  { name: "Amber Room", rank: "8", image: require("../../../assets/club/rank-8.png") },
  { name: "Lucky Lounge", rank: "7", image: require("../../../assets/club/rank-7.png") },
  { name: "Olive Room", rank: "6", image: require("../../../assets/club/rank-6.png") },
  { name: "Harbour Den", rank: "5", image: require("../../../assets/club/rank-5.png") },
  { name: "Copper Bar", rank: "4", image: require("../../../assets/club/rank-4.png") },
  { name: "Oak Parlour", rank: "3", image: require("../../../assets/club/rank-3.png") },
  { name: "Wooden Table", rank: "2", image: require("../../../assets/club/rank-2.png") },
];
export function Rooms({ onPlay, onClose }: { onPlay: () => void; onClose: () => void }) {
  const [selected, setSelected] = useState("J");
  return (
    <View style={styles.page}>
      <SheetHeader onBack={onClose} title="Road to Ace" />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.note, styles.preview]}>Concept preview</Text>
        {rooms.map(({ rank, image, name }, i) => (
          <PressableScale
            key={rank}
            onPress={() => (rank === selected ? onPlay() : setSelected(rank))}
            accessibilityState={{ selected: rank === selected }}
            style={[styles.card, rank === selected && styles.selected]}
          >
            <Image source={image} style={styles.art} />
            <Image style={{ width: 50, height: 57 }} source={badges[i]} />
            <View style={{ flex: 1 }}>
              <Text
                style={styles.title}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={maxScale.large}
              >
                {labels[i]}
              </Text>
              <Text style={styles.note} maxFontSizeMultiplier={maxScale.tight}>
                {name}
              </Text>
            </View>
            {rank === selected && (
              <Text style={styles.play} maxFontSizeMultiplier={maxScale.tight}>
                Play
              </Text>
            )}
          </PressableScale>
        ))}
      </ScrollView>
    </View>
  );
}
const styles = StyleSheet.create({
  page: {
    flex: 1,
    width: "100%",
    maxWidth: 510,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
    backgroundColor: colors.background,
  },
  scroll: { gap: 12, paddingBottom: 56 },
  note: { ...type.body, color: colors.textDim },
  preview: { textAlign: "center" },
  card: {
    borderRadius: 20,
    borderWidth: 2,
    borderColor: "#855438",
    overflow: "hidden",
    minHeight: 92,
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 18,
  },
  art: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", opacity: 0.68 },
  selected: { borderColor: colors.warning, minHeight: 124 },
  play: {
    ...type.heading,
    backgroundColor: "#b82c3b",
    color: colors.text,
    padding: 12,
    borderRadius: 14,
  },
  title: {
    flex: 1,
    ...type.title,
    color: colors.text,
    textShadowColor: "#140e10",
    textShadowRadius: 5,
    textShadowOffset: { width: 0, height: 2 },
  },
});
