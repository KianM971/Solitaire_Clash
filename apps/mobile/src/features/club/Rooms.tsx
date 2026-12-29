import { useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button } from "../../ui/Button";
import { PressableScale } from "../../ui/PressableScale";
import { SheetHeader } from "../../ui/SheetHeader";
import { colors, type } from "../../ui/theme";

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
      <Text style={styles.note}>Room previews · Progression coming soon</Text>
      <ScrollView contentContainerStyle={styles.scroll}>
        {rooms.map(({ rank, image, name }) => (
          <PressableScale
            key={rank}
            onPress={() => setSelected(rank)}
            accessibilityState={{ selected: rank === selected }}
            style={[styles.card, rank === selected && styles.selected]}
          >
            <Image source={image} style={styles.art} />
            <Text style={styles.rank}>{rank}</Text>
            <Text style={styles.title}>{name}</Text>
          </PressableScale>
        ))}
        <Button label="Play" kind="primary" onPress={onPlay} />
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
  note: { ...type.body, textAlign: "center", color: colors.textDim },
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
  rank: {
    backgroundColor: "#144247",
    color: colors.text,
    ...type.title,
    width: 48,
    textAlign: "center",
    paddingVertical: 8,
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: colors.warning,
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
