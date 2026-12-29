import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useAccount } from "../../lib/accountHooks";
import { haptic } from "../../lib/haptics";
import { Badge } from "../../ui/Badge";
import { PressableScale } from "../../ui/PressableScale";
import { type ClubPage, tabFor } from "../club/pages";
import { canClaim, progressOf } from "../rewards/daily";
import type { StageLayout } from "./stage";

interface ControlsProps {
  layout: StageLayout;
  onPlay: () => void;
  onRoom: () => void;
  page: ClubPage;
  open: (page: ClubPage) => void;
  newItem: boolean;
}

export function HomeControls({ layout, onPlay, onRoom, page, open, newItem }: ControlsProps) {
  const { y, inset, nav } = layout;

  const reduce = useReducedMotion();
  const ready = useAccount(canClaim);
  const daily = useAccount((state) => state.account?.daily);
  const progress = daily && progressOf(daily);
  const quests = progress
    ? `Quests. Daily reward. Day ${progress.today} of ${progress.length}.${ready ? " Ready to claim." : ""}`
    : "Quests. Daily reward";
  const tabs = [
    { label: "Shop", icon: require("../../../assets/club/shop.png") },
    { label: "Quests", icon: require("../../../assets/club/quests.png") },
    { label: "Play", icon: require("../../../assets/club/play.png") },
    { label: "Vault", icon: require("../../../assets/club/vault.png") },
    { label: "Social", icon: require("../../../assets/club/social.png") },
  ] as const;
  const selected = tabFor(page);

  return (
    <>
      {page === "Play" && (
        <>
          <PressableScale
            accessibilityLabel="Club Room"
            onPress={onRoom}
            outerStyle={[styles.roomHit, { top: inset + 494.5 * y - 26 }]}
            style={styles.room}
          >
            <View style={styles.pip} />
            <Text style={styles.roomText} maxFontSizeMultiplier={1.25}>
              Club Room
            </Text>
            <View style={styles.pip} />
          </PressableScale>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Find a match"
            accessibilityHint="Choose a mode, including solo play"
            onPress={() => {
              haptic("pickup");
              onPlay();
            }}
            style={({ pressed }) => [
              styles.find,
              { top: inset + 600 * y, height: 76 * y },
              pressed && styles.pressed,
              pressed && !reduce && styles.down,
            ]}
          >
            <View style={styles.trim} />
            <View style={styles.ornament} />
            <Text
              style={styles.title}
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.25}
            >
              Find a match
            </Text>
            <View style={styles.ornament} />
          </Pressable>
        </>
      )}
      {/* The whole raised button must be inside the parent's touch bounds. */}
      <View style={[styles.tabs, { height: nav + 26 }]} pointerEvents="box-none">
        <View style={styles.bar} />
        {tabs.map(({ label, icon }) => {
          const play = label === "Play";
          return (
            <PressableScale
              key={label}
              onPress={() => (play && page === "Play" ? onPlay() : open(label))}
              accessibilityLabel={
                label === "Vault" && newItem
                  ? "Vault. New item"
                  : label === "Quests"
                    ? quests
                    : label
              }
              accessibilityState={{ selected: label === selected }}
              outerStyle={play ? styles.center : styles.side}
              style={
                play
                  ? [styles.play, page !== "Play" && { backgroundColor: "#f9e8d4" }]
                  : [styles.link, label === selected && styles.active]
              }
            >
              <View>
                <Image
                  tintColor={!play && label === selected ? "#ffcf77" : undefined}
                  source={icon}
                  style={play ? styles.cards : styles.icon}
                />
                {((label === "Quests" && ready) || (label === "Vault" && newItem)) && <Badge />}
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
                style={
                  play
                    ? [styles.playLabel, page !== "Play" && { color: "#321820" }]
                    : [styles.label, label === selected && { color: "#ffcf77" }]
                }
              >
                {label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  roomHit: { position: "absolute", alignSelf: "center", width: 200 },
  room: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  pip: {
    width: 6,
    height: 6,
    transform: [{ rotate: "45deg" }],
    backgroundColor: "#d6a858",
    boxShadow: "0 0 0 2px #292120",
  },
  roomText: {
    color: "#ffdfa0",
    fontFamily: "FredokaSemiBold",
    fontSize: 18,
    textShadowColor: "#081c21",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 2,
  },
  find: {
    position: "absolute",
    left: "5.13%",
    right: "5.13%",
    borderRadius: 19,
    backgroundColor: "#ac253a",
    borderColor: "#40121c",
    borderWidth: 2,
    boxShadow: "0 5px #651125, 0 7px #260c16",
    flexDirection: "row",
    paddingHorizontal: "8%",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  pressed: { backgroundColor: "#9c2033", boxShadow: "0 2px #651125, 0 4px #260c16" },
  down: { transform: [{ translateY: 3 }] },
  trim: {
    position: "absolute",
    inset: 5,
    borderWidth: 1.5,
    borderRadius: 12,
    borderColor: "#e5807c",
  },
  ornament: { width: 9, height: 9, backgroundColor: "#efad97", transform: [{ rotate: "45deg" }] },
  title: {
    flexShrink: 1,
    fontFamily: "LilitaOne",
    fontSize: 32,
    color: "#fff3dd",
    letterSpacing: 0.25,
    textShadowColor: "#6b1525",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 0,
  },
  tabs: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 4,
  },
  bar: {
    position: "absolute",
    top: 26,
    bottom: 0,
    left: 0,
    right: 0,
    borderTopColor: "#a87a3c",
    borderTopWidth: 2,
    backgroundColor: "#100a0d",
    backgroundImage: "linear-gradient(to bottom, #211519, #100a0d 72%)",
    boxShadow: "0 -8px 26px #07030759",
  },
  side: { flex: 1, marginTop: 34 },
  center: { alignItems: "center", width: 86, paddingTop: 4 },
  link: { height: 52, alignItems: "center", justifyContent: "flex-end", gap: 3 },
  icon: { width: 27, height: 27 },
  label: { fontFamily: "FredokaSemiBold", fontSize: 14, color: "#bfae9f" },
  active: {
    backgroundImage: "linear-gradient(to bottom,#eba74435,transparent)",
    borderTopWidth: 2,
    borderTopColor: "#ffcf77",
  },
  play: {
    width: 76,
    height: 76,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#b82c3b",
    borderColor: "#0a0708",
    borderWidth: 3,
    borderRadius: 26,
    boxShadow: "0 0 0 2px #a87a3c, 0 6px 0 2px #6a1320, inset 0 2px rgba(255,255,255,0.35)",
  },
  cards: { width: 38, height: 34 },
  playLabel: { fontFamily: "FredokaBold", fontSize: 16, color: "#f9e8d4" },
});
