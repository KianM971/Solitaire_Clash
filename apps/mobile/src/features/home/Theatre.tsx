import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  css,
  Easing,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { useAnnouncement } from "../how-to-play/screenReader";
import type { StageLayout } from "./stage";

type King = "hearts" | "spades";
const lines = { hearts: "Back for more, darling?", spades: "You again." };
const ease = Easing.bezier(0.2, 0.8, 0.24, 1);
const dust = Array.from({ length: 24 }, (_, i) => ({
  left: `${(i * 73) % 100}%` as const,
  top: `${16 + ((i * 37) % 77)}%` as const,
  width: 1 + (i % 4),
  height: 1 + (i % 4),
  animationDelay: -330 * i,
}));

/** Separate foreground so the kings can move behind the rim of the table. */
export function Theatre({ layout, covered }: { layout: StageLayout; covered: boolean }) {
  const { x, y, inset, height } = layout;
  const focused = useIsFocused();
  const animate = !useReducedMotion() && focused && !covered;
  const [speaker, setSpeaker] = useState<King | null>(null);
  const speech = speaker ? lines[speaker] : "";
  useAnnouncement(speech, speech);
  useEffect(() => {
    if (!focused || covered) setSpeaker(null);
    if (!speaker) return;
    const timeout = setTimeout(() => setSpeaker(null), 2700);
    return () => clearTimeout(timeout);
  }, [speaker, focused, covered]);

  return (
    <View style={[styles.scene, { top: inset, height }]} pointerEvents="box-none">
      <Image
        source={require("../../../assets/club/theatre.png")}
        style={styles.full}
        resizeMode="stretch"
      />
      {animate && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Animated.Image
            source={require("../../../assets/club/heart.png")}
            style={[
              styles.drift,
              { left: 104 * x, top: 236 * y, width: 26 * x, height: 26 * x, opacity: 0.5 },
            ]}
          />
          <Animated.Image
            source={require("../../../assets/club/diamond.png")}
            style={[
              styles.drift,
              {
                left: 192 * x,
                top: 268 * y,
                width: 22 * x,
                height: 22 * x,
                opacity: 0.45,
                animationDelay: -3000,
              },
            ]}
          />
        </View>
      )}
      {(["hearts", "spades"] as const).map((king) => (
        <Character
          key={king}
          king={king}
          layout={layout}
          animate={animate}
          speaking={speaker === king}
          onPress={() => setSpeaker(speaker === king ? null : king)}
        />
      ))}
      <Image
        pointerEvents="none"
        source={require("../../../assets/club/table.png")}
        style={[styles.table, { top: 422 * y, height: 340 * y }]}
        resizeMode="stretch"
      />
      {speaker && (
        <Animated.View
          pointerEvents="none"
          entering={FadeIn.duration(140)}
          style={[
            styles.bubble,
            speaker === "hearts" ? { top: 196 * y, left: 16 * x } : { top: 192 * y, right: 20 * x },
          ]}
        >
          <Text style={styles.say} maxFontSizeMultiplier={1.3}>
            {speech}
          </Text>
        </Animated.View>
      )}
      <View style={styles.glow} pointerEvents="none" />
      {animate && (
        <View style={styles.dust} pointerEvents="none">
          {dust.map((dot) => (
            <Animated.View key={dot.left} style={[styles.glint, dot]} />
          ))}
        </View>
      )}
    </View>
  );
}

interface CharacterProps {
  king: King;
  layout: StageLayout;
  animate: boolean;
  speaking: boolean;
  onPress: () => void;
}

function Character({ king, layout, animate, speaking, onPress }: CharacterProps) {
  const { x, y, kingScale: scale } = layout;
  const hearts = king === "hearts";
  const side = hearts ? -1 : 1;
  const width = (hearts ? 222 : 188) * scale;
  const height = (hearts ? 296 : 295) * scale;
  const focused = useIsFocused();
  const reduce = useReducedMotion();
  const entrance = useSharedValue(0);
  const hop = useSharedValue(0);
  useEffect(() => {
    if (!focused || reduce) return;
    entrance.value = 1;
    entrance.value = withDelay(80, withTiming(0, { duration: 620, easing: ease }));
  }, [focused, entrance, reduce]);
  const pose = useAnimatedStyle(() => ({
    transform: [
      { translateX: side * 45 * entrance.value },
      { translateY: 24 * entrance.value - 14 * hop.value },
      { rotate: `${side * (8 * entrance.value + 5 * hop.value)}deg` },
    ],
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hearts ? "King of Hearts" : "King of Spades"}
      accessibilityHint="Shows the king’s reaction"
      style={({ pressed }) => [
        styles.king,
        {
          left: (hearts ? 105 : 300) * x - width / 2,
          top: (hearts ? 222 : 220) * y,
          width,
          height,
          opacity: pressed ? 0.9 : 1,
        },
      ]}
      onPress={() => {
        if (animate) {
          hop.value = 1;
          hop.value = withTiming(0, { duration: 430, easing: ease });
        }
        onPress();
      }}
    >
      <Animated.View style={[styles.full, pose]}>
        <Animated.View
          style={[styles.full, animate && styles.sway, animate && !hearts && styles.rival]}
        >
          <Image
            source={
              hearts
                ? require("../../../assets/club/hearts.png")
                : require("../../../assets/club/spades.png")
            }
            style={[styles.full, !hearts && speaking && styles.hidden]}
          />
          {!hearts && (
            <Image
              source={require("../../../assets/club/spades-surprised.png")}
              style={[styles.full, !speaking && styles.hidden]}
            />
          )}
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = css.create({
  scene: { position: "absolute", width: "100%" },
  full: { position: "absolute", width: "100%", height: "100%" },
  hidden: { opacity: 0 },
  table: { position: "absolute", width: "100%" },
  king: {
    position: "absolute",
    shadowColor: "#17040c",
    shadowOffset: { width: 1, height: 8 },
    shadowRadius: 6,
    shadowOpacity: 0.28,
  },
  sway: {
    transformOrigin: "50% 100%",
    animationName: {
      from: { transform: [{ rotate: "-1.5deg" }] },
      to: { transform: [{ rotate: "1.5deg" }] },
    },
    animationDuration: 2800,
    animationTimingFunction: "ease-in-out",
    animationDirection: "alternate",
    animationIterationCount: "infinite",
  },
  rival: { animationDelay: -2800 },
  drift: {
    position: "absolute",
    animationName: {
      from: { transform: [{ translateY: 0 }, { rotate: "0deg" }] },
      to: { transform: [{ translateY: -12 }, { rotate: "8deg" }] },
    },
    animationDuration: 3500,
    animationTimingFunction: "ease-in-out",
    animationDirection: "alternate",
    animationIterationCount: "infinite",
  },
  dust: { position: "absolute", top: 0, width: "100%", height: "75%" },
  glint: {
    position: "absolute",
    backgroundColor: "#fff0ab",
    borderRadius: 2,
    boxShadow: "0 0 7px #ffcf65",
    animationName: {
      from: { opacity: 0.05, transform: [{ translateY: 8 }] },
      to: { opacity: 0.85, transform: [{ translateY: -9 }] },
    },
    animationDuration: 2000,
    animationTimingFunction: "ease-in-out",
    animationDirection: "alternate",
    animationIterationCount: "infinite",
  },
  glow: {
    ...StyleSheet.absoluteFill,
    mixBlendMode: "screen",
    opacity: 0.64,
    backgroundImage:
      "radial-gradient(ellipse 52% 48% at 50% 39%, #ffd17f48, #ffd17f00), linear-gradient(to right, #2c020a52, #2c020a00 17%, #2c020a00 83%, #2c020a52)",
  },
  bubble: {
    position: "absolute",
    maxWidth: "90%",
    backgroundColor: "#f9e8d4",
    borderWidth: 2,
    borderColor: "#a87a3c",
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 8,
    boxShadow: "0 4px #c9ae8c",
  },
  say: { fontFamily: "FredokaSemiBold", fontSize: 16, color: "#1b2435" },
});
