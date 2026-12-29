import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Animated, { css, FadeInDown, useReducedMotion, ZoomIn } from "react-native-reanimated";
import { PressableScale } from "../../ui/PressableScale";
import { colors, type } from "../../ui/theme";
import type { ClubPage } from "./pages";

const categories = [
  {
    label: "Designs",
    page: "Designs",
    image: require("../../../assets/club/designs.png"),
    color: "#b82c3b",
  },
  {
    label: "Power-ups",
    page: null,
    image: require("../../../assets/club/boost.png"),
    color: "#1d5459",
  },
  {
    label: "Coins",
    page: "coins",
    image: require("../../../assets/club/coins-1.png"),
    color: "#e8ba64",
  },
  {
    label: "Gems",
    page: "gems",
    image: require("../../../assets/club/gems-1.png"),
    color: "#f9e8d4",
  },
] as const;
const packs = {
  coins: [
    require("../../../assets/club/coins-0.png"),
    require("../../../assets/club/coins-1.png"),
    require("../../../assets/club/coins-2.png"),
    require("../../../assets/club/coins-3.png"),
  ],
  gems: [
    require("../../../assets/club/gems-0.png"),
    require("../../../assets/club/gems-1.png"),
    require("../../../assets/club/gems-2.png"),
    require("../../../assets/club/gems-3.png"),
  ],
};
const quantities = { coins: [500, 1500, 4000, 10000], gems: [80, 500, 1200, 2500] };
const sets = [
  {
    name: "Midnight Casino",
    back: require("../../../assets/club/midnight.png"),
    table: require("../../../assets/club/room-ace.png"),
  },
  {
    name: "Sakura Palace",
    back: require("../../../assets/club/sakura.png"),
    table: require("../../../assets/club/room-queen.png"),
  },
];
const backs = [
  { name: "Candy Kingdom", image: require("../../../assets/club/candy.png") },
  { name: "Winter Royals", image: require("../../../assets/club/winter.png") },
  { name: "Pirate’s Fortune", image: require("../../../assets/club/pirate.png") },
];
const designs = [
  { label: "Card backs", path: "/customise/backs", art: require("../../../assets/club/royal.png") },
  {
    label: "Tables",
    path: "/customise/tables",
    art: require("../../../assets/club/room-jack.png"),
  },
  { label: "Faces", path: "/customise/faces", art: require("../../../assets/club/avatar.png") },
] as const;

export function Shop({
  page,
  open,
}: {
  page: "Shop" | "coins" | "gems" | "Designs";
  open: (page: ClubPage) => void;
}) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [selected, setSelected] = useState<number | null>(null);
  if (page !== "Shop")
    return (
      <>
        <View style={styles.banner}>
          <Image source={require("../../../assets/club/cashier.png")} style={styles.full} />
          <Animated.Image
            entering={FadeInDown.duration(350)}
            source={
              page === "coins"
                ? require("../../../assets/club/dealer.png")
                : require("../../../assets/club/joker.png")
            }
            style={styles.clerk}
            resizeMode="contain"
          />
          <Text style={styles.speech}>
            {page === "Designs"
              ? "Dress to win."
              : page === "coins"
                ? "Fair trade, no?"
                : "Shiny things!"}
          </Text>
        </View>
        {page === "Designs" ? (
          <>
            <View style={styles.section}>
              <Text style={styles.subtitle}>Full sets</Text>
              <Text style={styles.badge}>Preview only</Text>
            </View>
            <View style={styles.grid}>
              {sets.map(({ name, back, table }, index) => (
                <PressableScale
                  key={name}
                  outerStyle={styles.cell}
                  onPress={() => setSelected(selected === index ? null : index)}
                  accessibilityLabel={name}
                  accessibilityState={{ selected: selected === index }}
                  style={[styles.set, selected === index && styles.chosen]}
                >
                  <Image source={table} style={styles.table} />
                  <Animated.Image
                    key={String(selected === index)}
                    entering={ZoomIn.duration(240)}
                    source={back}
                    style={[styles.back, selected === index && styles.zoom]}
                    resizeMode="contain"
                  />
                  <Text style={styles.setName} numberOfLines={1} adjustsFontSizeToFit>
                    {name}
                  </Text>
                </PressableScale>
              ))}
            </View>
            <Text style={styles.subtitle}>Card backs</Text>
            <View style={styles.grid}>
              {backs.map(({ name, image }, index) => (
                <PressableScale
                  key={name}
                  outerStyle={{ width: "31%" }}
                  onPress={() => setSelected(selected === index + 2 ? null : index + 2)}
                  accessibilityState={{ selected: selected === index + 2 }}
                  style={[styles.pack, selected === index + 2 && styles.chosen]}
                >
                  <Image source={image} resizeMode="contain" style={styles.pile} />
                  <Text style={styles.setName} adjustsFontSizeToFit numberOfLines={1}>
                    {name}
                  </Text>
                </PressableScale>
              ))}
            </View>
            {selected !== null && (
              <Text style={styles.note}>
                {sets[selected]?.name ?? backs[selected - 2]?.name} · Coming soon
              </Text>
            )}
            <Text style={styles.subtitle}>Available designs</Text>
            {designs.map(({ label, path, art }) => (
              <PressableScale key={label} onPress={() => router.push(path)} style={styles.row}>
                <Image source={art} style={styles.sample} resizeMode="contain" />
                <Text style={styles.title}>{label}</Text>
                <Text style={styles.title}>›</Text>
              </PressableScale>
            ))}
            <PressableScale style={styles.row} onPress={() => open("Vault")}>
              <Text style={styles.title}>View collections in Vault</Text>
            </PressableScale>
          </>
        ) : (
          <>
            <View style={styles.grid}>
              {packs[page].map((image, index) => (
                <PressableScale
                  key={image}
                  outerStyle={styles.cell}
                  onPress={() => setSelected(index)}
                  accessibilityLabel={`${quantities[page][index]} ${page}, preview`}
                  accessibilityState={{ selected: selected === index }}
                  style={[styles.pack, selected === index && styles.chosen]}
                >
                  <Text style={styles.amount}>{quantities[page][index]}</Text>
                  <Image source={image} style={styles.pile} resizeMode="contain" />
                  <Text style={styles.title}>{selected === index ? "Coming soon" : "Preview"}</Text>
                </PressableScale>
              ))}
            </View>
            <Text style={styles.note}>Pack previews only. Purchases aren’t available yet.</Text>
          </>
        )}
      </>
    );
  return (
    <View style={styles.shop}>
      <View style={styles.bank}>
        <Image source={require("../../../assets/club/bank.png")} style={styles.full} />
        <Animated.Image
          entering={FadeInDown.duration(550)}
          source={require("../../../assets/club/joker.png")}
          style={styles.joker}
          resizeMode="contain"
        />
        {!reduced && (
          <Animated.View pointerEvents="none" style={motion.shutter}>
            <Text style={styles.sign}>Back in a sec</Text>
          </Animated.View>
        )}
      </View>
      <Image
        source={require("../../../assets/club/crest.png")}
        style={styles.crest}
        resizeMode="contain"
      />
      <Image
        source={require("../../../assets/club/counter.png")}
        style={styles.counter}
        resizeMode="stretch"
      />
      <Text style={styles.prompt}>What’ll{"\n"}it be?</Text>
      {categories.map(({ label, image, page: next, color }, i) => (
        <Animated.View
          entering={ZoomIn.delay(500 + i * 80).duration(280)}
          key={label}
          style={[
            styles.tile,
            i % 2 ? { right: 0 } : { left: 0 },
            i < 2 ? { top: "12%" } : { bottom: "2%" },
          ]}
        >
          <PressableScale
            disabled={!next}
            onPress={() => next && open(next)}
            style={[styles.button, { backgroundColor: color }]}
          >
            <Image source={image} style={styles.icon} resizeMode="contain" />
            <Text
              style={[styles.caption, i > 1 && { color: "#231a22" }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {label}
            </Text>
            {!next && <Text style={styles.soon}>Coming soon</Text>}
          </PressableScale>
        </Animated.View>
      ))}
    </View>
  );
}
const motion = css.create({
  shutter: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#bc883c",
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 10,
    borderColor: "#3f231a",
    animationName: {
      from: { transform: [{ translateY: 0 }] },
      to: { transform: [{ translateY: "-105%" }] },
    },
    animationFillMode: "forwards",
    animationDuration: 680,
    animationDelay: 150,
  },
});
const styles = StyleSheet.create({
  shop: { minHeight: 480, flexGrow: 1, marginHorizontal: -6 },
  bank: {
    position: "absolute",
    top: "6%",
    left: "7%",
    width: "86%",
    height: "62%",
    overflow: "hidden",
    borderTopLeftRadius: 150,
    borderTopRightRadius: 150,
    backgroundColor: "#22140a",
    borderWidth: 9,
    borderColor: "#d2a153",
  },
  full: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" },
  joker: { position: "absolute", width: "70%", height: "86%", left: "15%", bottom: "-8%" },
  crest: { position: "absolute", top: 0, width: "55%", height: "10%", alignSelf: "center" },
  counter: { position: "absolute", bottom: "-5%", height: "40%", width: "106%", left: "-3%" },
  tile: { position: "absolute", width: "33%" },
  button: {
    minHeight: 112,
    borderRadius: 24,
    borderColor: "#ad8246",
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 6px #421c22,0 10px 12px #0005",
    paddingVertical: 6,
  },
  icon: { width: "82%", height: 67 },
  caption: { ...type.heading, fontFamily: "FredokaBold", color: colors.text },
  soon: { ...type.small, fontSize: 13, color: colors.warning },
  sign: {
    ...type.title,
    color: colors.text,
    padding: 12,
    backgroundColor: "#a42136",
    transform: [{ rotate: "-6deg" }],
  },
  prompt: {
    position: "absolute",
    alignSelf: "center",
    bottom: "8%",
    textAlign: "center",
    ...type.body,
    color: colors.text,
    padding: 8,
    borderRadius: 12,
    backgroundColor: "#140e10",
    overflow: "hidden",
  },
  banner: { height: 180, borderRadius: 24, overflow: "hidden" },
  clerk: { width: 160, height: 225, position: "absolute", bottom: -55, left: 4 },
  speech: {
    ...type.heading,
    color: "#251925",
    position: "absolute",
    right: 12,
    top: 44,
    backgroundColor: "#f9e8d4",
    borderRadius: 18,
    overflow: "hidden",
    padding: 12,
  },
  amount: { ...type.title, color: "#291c24" },
  section: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  subtitle: { ...type.title, color: colors.text },
  badge: { ...type.small, color: colors.warning },
  set: {
    alignItems: "center",
    backgroundColor: "#f9e8d4",
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "#a87a3c",
    paddingBottom: 8,
    gap: 8,
  },
  setName: { ...type.small, color: "#361f29", textAlign: "center" },
  table: { width: "100%", height: 116 },
  back: {
    position: "absolute",
    top: 14,
    width: "50%",
    height: 90,
    transform: [{ rotate: "-10deg" }],
  },
  zoom: { height: 110, top: 3, transform: [{ rotate: "0deg" }] },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 16 },
  cell: { width: "48%" },
  pack: {
    alignItems: "center",
    gap: 6,
    padding: 12,
    borderRadius: 20,
    backgroundColor: "#f9e8d4",
    borderWidth: 2,
    borderColor: "#a87a3c",
  },
  chosen: { backgroundColor: "#ffcf77" },
  pile: { width: "100%", height: 90 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderRadius: 18,
    backgroundColor: "#f9e8d4",
    boxShadow: "0 4px #b58b6a",
  },
  title: { ...type.heading, color: "#361f29" },
  sample: { width: 76, height: 72, borderRadius: 8 },
  note: { ...type.body, color: colors.textDim, textAlign: "center" },
});
