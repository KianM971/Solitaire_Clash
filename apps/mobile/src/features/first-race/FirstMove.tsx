import { useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { haptic } from "../../lib/haptics";
import { Button } from "../../ui/Button";
import { PressableScale } from "../../ui/PressableScale";
import { colors, type } from "../../ui/theme";

function LessonCard({ rank }: { rank: 4 | 5 | 9 }) {
  return (
    <View style={styles.card}>
      <Text style={[styles.rank, rank === 9 && { color: "#1b2435" }]} allowFontScaling={false}>
        {rank}
      </Text>
      <Image
        source={
          rank === 9
            ? require("../../../assets/club/lesson-black.png")
            : require("../../../assets/club/lesson-red.png")
        }
        style={styles.suit}
      />
    </View>
  );
}

/** The studio's single guided move is an illustration, separate from a real deal. */
export function FirstMove({ onRace, onSkip }: { onRace: () => void; onSkip: () => void }) {
  const [done, setDone] = useState(false);
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} alwaysBounceVertical={false}>
        <View style={styles.bar} />
        <View style={styles.scene}>
          <Animated.Image
            key={String(done)}
            entering={ZoomIn.duration(260)}
            style={styles.king}
            resizeMode="contain"
            source={
              done
                ? require("../../../assets/club/cool.png")
                : require("../../../assets/club/hearts.png")
            }
          />
          <Text accessibilityLiveRegion="polite" style={styles.bubble}>
            {done
              ? "Magnifique! First to get all 52 home wins."
              : "Cards go home in order.\nTap the 5!"}
          </Text>
        </View>
        <View style={styles.table}>
          <View style={styles.pile}>
            <LessonCard rank={4} />
            {done && (
              <Animated.View entering={ZoomIn.duration(240)} style={{ position: "absolute" }}>
                <LessonCard rank={5} />
              </Animated.View>
            )}
            <Text style={styles.label}>Home</Text>
          </View>
          <View style={styles.pile}>
            {done ? (
              <Animated.View entering={FadeIn.duration(220)}>
                <LessonCard rank={9} />
              </Animated.View>
            ) : (
              <PressableScale
                accessibilityLabel="Move the five of hearts home"
                withHaptic={false}
                onPress={() => {
                  haptic("foundation");
                  setDone(true);
                }}
              >
                <LessonCard rank={5} />
                <Image style={styles.hand} source={require("../../../assets/club/point.png")} />
              </PressableScale>
            )}
            <Text style={styles.label}>Your card</Text>
          </View>
        </View>
        <View style={styles.footer}>
          {done ? (
            <Button label="Race a ghost" kind="primary" onPress={onRace} />
          ) : (
            <Text style={styles.label}>Tap the 5 to send it home</Text>
          )}
        </View>
      </ScrollView>
      <Button label="Skip" kind="plain" onPress={onSkip} />
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingTop: 10 },
  bar: {
    marginHorizontal: 16,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.accent,
    borderWidth: 1.5,
    borderColor: "#a87a3c",
  },
  scene: {
    minHeight: 210,
    flexGrow: 1,
    maxHeight: 282,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 16,
    width: "100%",
    maxWidth: 430,
    alignSelf: "center",
  },
  king: { width: "50%", height: "100%", position: "absolute", bottom: 0 },
  bubble: {
    width: "50%",
    marginLeft: "auto",
    padding: 16,
    backgroundColor: colors.primary,
    color: "#1b2435",
    ...type.heading,
    fontSize: 22,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: "#a87a3c",
    overflow: "hidden",
  },
  table: {
    backgroundColor: "#123235",
    backgroundImage: "radial-gradient(ellipse at 50% 40%,#1f555a,#123235 40%,#0d2628)",
    borderTopWidth: 10,
    borderColor: "#d3a048",
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    paddingVertical: 36,
    flexDirection: "row",
    justifyContent: "center",
    gap: 44,
    flexGrow: 1,
  },
  pile: { alignItems: "center", gap: 16 },
  card: {
    width: 116,
    height: 171,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "#c9ae8c",
    backgroundColor: colors.primary,
    boxShadow: "0 6px #c4a683,0 10px 12px #0005",
  },
  rank: { fontFamily: "FredokaBold", fontSize: 46, marginLeft: 12, marginTop: 8, color: "#a42136" },
  suit: { position: "absolute", right: 10, bottom: 14, width: 65, height: 65 },
  hand: { position: "absolute", width: 54, height: 60, left: 62, top: 122 },
  label: { ...type.heading, fontSize: 19, textAlign: "center", color: colors.text },
  footer: {
    padding: 16,
    minHeight: 84,
    justifyContent: "center",
    borderTopWidth: 3,
    borderColor: "#a87a3c",
  },
});
