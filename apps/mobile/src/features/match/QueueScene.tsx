import { useEffect, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Animated, {
  css,
  FadeInLeft,
  FadeInRight,
  useReducedMotion,
  ZoomIn,
} from "react-native-reanimated";
import { colors, maxScale, type } from "../../ui/theme";
import { formatClock } from "./format";

const hearts = require("../../../assets/club/hearts.png");
const spades = require("../../../assets/club/spades.png");

export function QueueScene() {
  const [seconds, setSeconds] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <View style={styles.scene}>
      <Text style={styles.heading}>Finding a rival</Text>
      <Text style={styles.clock}>{formatClock(seconds * 1000, false)}</Text>
      <View style={styles.cast}>
        <Animated.Image
          entering={FadeInLeft.duration(500)}
          source={hearts}
          resizeMode="contain"
          style={styles.king}
        />
        <Animated.Image
          entering={FadeInRight.duration(500)}
          source={spades}
          resizeMode="contain"
          style={[styles.king, { right: 0, opacity: 0.26 }]}
        />
        <Text style={styles.question}>?</Text>
        <Image
          source={require("../../../assets/club/queue-table.png")}
          style={styles.table}
          resizeMode="stretch"
        />
        <View style={styles.cards}>
          {[-1, 0, 1].map((n) => (
            <Animated.Image
              key={n}
              source={require("../../../assets/club/royal.png")}
              style={[styles.card, !reduce && styles.bounce, { animationDelay: 150 * (n + 1) }]}
            />
          ))}
        </View>
      </View>
      <View style={styles.tip}>
        <Image source={require("../../../assets/club/joker.png")} style={styles.joker} />
        <View style={{ flex: 1 }}>
          <Text style={styles.jokerTitle}>Joker’s tip</Text>
          <Text style={styles.copy}>Dig into the tallest face-down pile first.</Text>
        </View>
      </View>
    </View>
  );
}

export function Versus({
  rival,
  caption,
  count,
}: {
  rival: string;
  caption: string;
  count: string;
}) {
  return (
    <View pointerEvents="none" style={styles.versus}>
      <Image
        source={require("../../../assets/club/duel.png")}
        resizeMode="stretch"
        style={styles.full}
      />
      <Animated.Image
        entering={FadeInRight.duration(430)}
        source={spades}
        resizeMode="contain"
        style={styles.rival}
      />
      <Animated.Image
        entering={FadeInLeft.duration(430)}
        source={hearts}
        resizeMode="contain"
        style={styles.you}
      />
      <Text
        numberOfLines={2}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={maxScale.tight}
        style={[styles.name, { top: "14%", left: "5%" }]}
      >
        {rival}
      </Text>
      <Text
        style={[styles.name, { bottom: "19%", right: "4%" }]}
        maxFontSizeMultiplier={maxScale.tight}
      >
        You
      </Text>
      <Animated.Image
        entering={ZoomIn.delay(180).duration(250)}
        source={require("../../../assets/club/vs.png")}
        style={styles.vs}
      />
      <View style={styles.bottom}>
        <Image source={require("../../../assets/club/royal.png")} style={styles.card} />
        <Text style={styles.mode} maxFontSizeMultiplier={maxScale.tight}>
          {caption === "Same deck" ? caption : `Same deck · ${caption}`}
        </Text>
        <Animated.Text
          key={count}
          entering={ZoomIn.duration(175)}
          accessibilityLiveRegion="assertive"
          maxFontSizeMultiplier={maxScale.tight}
          style={styles.count}
        >
          {count}
        </Animated.Text>
      </View>
    </View>
  );
}

const styles = css.create({
  scene: {
    width: "100%",
    maxWidth: 510,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingTop: 14,
  },
  heading: { ...type.title, fontSize: 36, color: colors.text },
  clock: {
    ...type.heading,
    color: colors.warning,
    paddingHorizontal: 18,
    paddingVertical: 8,
    backgroundColor: colors.background,
    borderRadius: 18,
    overflow: "hidden",
  },
  cast: { width: "100%", flex: 1, maxHeight: 390 },
  king: { position: "absolute", width: "50%", height: "82%", top: 0 },
  question: {
    position: "absolute",
    top: "16%",
    right: "19%",
    fontFamily: "LilitaOne",
    color: colors.text,
    fontSize: 80,
  },
  table: { position: "absolute", width: "100%", height: "37%", bottom: 0 },
  cards: { position: "absolute", bottom: "7%", flexDirection: "row", alignSelf: "center", gap: 6 },
  card: { width: 34, height: 51 },
  bounce: {
    animationName: {
      from: { transform: [{ translateY: 0 }] },
      to: { transform: [{ translateY: -14 }] },
    },
    animationDuration: 460,
    animationIterationCount: "infinite",
    animationDirection: "alternate",
  },
  tip: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    marginHorizontal: 24,
    padding: 12,
    borderRadius: 20,
    backgroundColor: colors.primary,
  },
  joker: { width: 50, height: 76 },
  jokerTitle: { ...type.heading, color: "#881e34" },
  copy: { ...type.body, color: "#241a20" },
  versus: {
    ...StyleSheet.absoluteFill,
    zIndex: 4000,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  full: { position: "absolute", width: "100%", height: "100%" },
  rival: { position: "absolute", width: "51%", height: "40%", right: "3%", top: "2%" },
  you: { position: "absolute", width: "53%", height: "42%", left: 0, bottom: "6%" },
  name: {
    position: "absolute",
    width: "42%",
    ...type.display,
    fontSize: 36,
    textAlign: "center",
    color: colors.text,
  },
  vs: { width: 118, height: 118 },
  bottom: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    padding: 12,
    borderTopWidth: 3,
    borderColor: "#a87a3c",
    backgroundColor: colors.background,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  mode: { ...type.heading, color: colors.text, flexShrink: 1 },
  count: { ...type.title, fontSize: 38, color: colors.warning },
});
