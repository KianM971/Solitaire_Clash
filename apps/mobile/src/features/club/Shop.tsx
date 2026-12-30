import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Animated, { css, FadeInDown, useReducedMotion, ZoomIn } from "react-native-reanimated";
import { PressableScale } from "../../ui/PressableScale";
import { colors, maxScale, type } from "../../ui/theme";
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
    page: "Power-ups",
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
const boosts = [
  {
    name: "Hint",
    detail: "Shows your next best move.",
    price: 60,
    icon: require("../../../assets/club/hint.png"),
  },
  {
    name: "Peek",
    detail: "Preview an Arcade boost.",
    price: 80,
    icon: require("../../../assets/club/peek.png"),
  },
];

export function Shop({
  preview,
  page,
  open,
}: {
  page: "Shop" | "Power-ups" | "coins" | "gems" | "Designs";
  open: (page: ClubPage) => void;
  preview: (name: string) => void;
}) {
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
          <Text style={styles.speech} maxFontSizeMultiplier={maxScale.tight}>
            {page === "Designs"
              ? "Dress to win."
              : page === "coins"
                ? "Fair trade, no?"
                : page === "Power-ups"
                  ? "Arcade specials!"
                  : "Shiny things!"}
          </Text>
        </View>
        {page === "Power-ups" ? (
          <>
            {boosts.map(({ name, detail, price, icon }, i) => (
              <PressableScale
                key={name}
                onPress={() => setSelected(i)}
                accessibilityLabel={`${name}. ${detail} ${price} coins, preview`}
                accessibilityState={{ selected: selected === i }}
                style={[styles.row, selected === i && styles.chosen]}
              >
                <Image source={icon} style={{ width: 54, height: 54 }} />
                <View style={{ flex: 1, gap: 6, marginLeft: 14 }}>
                  <Text style={styles.title}>{name}</Text>
                  <Text style={styles.detail}>{detail}</Text>
                  <View style={styles.price}>
                    <Image
                      source={require("../../../assets/club/coins.png")}
                      style={{ width: 24, height: 24 }}
                    />
                    <Text style={styles.title}>{price}</Text>
                  </View>
                </View>
              </PressableScale>
            ))}
            <Text style={styles.note}>Arcade only · Concept preview</Text>
          </>
        ) : page === "Designs" ? (
          <>
            <View style={styles.section}>
              <Text style={styles.subtitle} maxFontSizeMultiplier={maxScale.tight}>
                Full sets
              </Text>
              <Text style={styles.badge} maxFontSizeMultiplier={maxScale.tight}>
                6 pieces each
              </Text>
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
                  <Text
                    style={styles.setName}
                    numberOfLines={2}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={maxScale.tight}
                  >
                    {name}
                  </Text>
                </PressableScale>
              ))}
            </View>
            <Text style={styles.subtitle} maxFontSizeMultiplier={maxScale.tight}>
              Card backs
            </Text>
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
                  <Text
                    style={[styles.setName, styles.wide]}
                    adjustsFontSizeToFit
                    numberOfLines={2}
                    maxFontSizeMultiplier={maxScale.bar}
                  >
                    {name}
                  </Text>
                </PressableScale>
              ))}
            </View>
            {selected !== null && (
              <PressableScale
                style={styles.row}
                onPress={() => {
                  const name = sets[selected]?.name ?? backs[selected - 2]?.name;
                  if (name) preview(name);
                }}
              >
                <Text style={styles.title}>Preview in Vault</Text>
              </PressableScale>
            )}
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
                  <Text
                    style={styles.amount}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={maxScale.tight}
                  >
                    {quantities[page][index]}
                  </Text>
                  <Image source={image} style={styles.pile} resizeMode="contain" />
                  <Text
                    style={styles.title}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={maxScale.tight}
                  >
                    {selected === index || page === "gems"
                      ? "Preview"
                      : `${[10, 25, 60, 140][index]} gems`}
                  </Text>
                </PressableScale>
              ))}
            </View>
            <Text style={styles.note}>Concept preview</Text>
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
      <Text style={styles.prompt} maxFontSizeMultiplier={maxScale.tight}>
        What’ll{"\n"}it be?
      </Text>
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
            onPress={() => open(next)}
            style={[styles.button, { backgroundColor: color }]}
          >
            <Image source={image} style={styles.icon} resizeMode="contain" />
            <Text
              style={[styles.caption, i > 1 && { color: "#231a22" }]}
              maxFontSizeMultiplier={maxScale.tight}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {label}
            </Text>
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
  section: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  subtitle: { ...type.title, color: colors.text },
  badge: { ...type.small, color: colors.warning, flexShrink: 1 },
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
  /** Up to the edge of the tile, because the names are long for a third of the row. */
  wide: { marginHorizontal: -8 },
  detail: { ...type.small, color: "#361f29" },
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
  /** A ring as well, so it is not shown by color alone. */
  chosen: { backgroundColor: "#ffcf77", boxShadow: "0 0 0 3px #b82c3b" },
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
  price: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    backgroundColor: "#e8ba64",
    padding: 8,
    borderRadius: 12,
  },
  note: { ...type.body, color: colors.textDim, textAlign: "center" },
});
