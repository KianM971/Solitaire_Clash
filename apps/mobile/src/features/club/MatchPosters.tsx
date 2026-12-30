import { Alert, Image, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { hasPublicQueue } from "../../net/connect";
import { PressableScale } from "../../ui/PressableScale";
import { colors, type } from "../../ui/theme";

interface Props {
  onClose: () => void;
  onRace: () => void;
  onSpeed: () => void;
  onInvite: () => void;
}
export function MatchPosters({ onClose, onRace, onSpeed, onInvite }: Props) {
  const ranked = () =>
    Alert.alert("Best of 3", "Series play isn’t available on this server yet.", [
      hasPublicQueue()
        ? { text: "Play 1v1", onPress: onRace }
        : { text: "Challenge a friend", onPress: onInvite },
      { text: "Cancel", style: "cancel" },
    ]);
  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <PressableScale accessibilityLabel="Back" onPress={onClose} style={styles.back}>
          <Image
            style={{ width: 22, height: 22 }}
            source={require("../../../assets/club/back-arrow.png")}
          />
        </PressableScale>
        <Text style={styles.heading} adjustsFontSizeToFit numberOfLines={1}>
          Pick your match
        </Text>
      </View>
      {[false, true].map((speed, i) => (
        <Animated.View key={String(speed)} entering={FadeInDown.delay(i * 75).duration(360)}>
          <PressableScale
            onPress={speed ? onSpeed : ranked}
            style={[styles.poster, speed ? styles.green : styles.red]}
          >
            <Image
              style={styles.print}
              source={
                speed
                  ? require("../../../assets/club/heart-print.png")
                  : require("../../../assets/club/spade-print.png")
              }
            />
            <Image
              source={
                speed
                  ? require("../../../assets/club/cool.png")
                  : require("../../../assets/club/spades.png")
              }
              style={[styles.king, speed && styles.cool]}
              resizeMode="contain"
            />
            <View style={styles.copy}>
              <Text style={styles.name} maxFontSizeMultiplier={1.12}>
                {speed ? "Speed round" : "Best of 3"}
              </Text>
              <Text style={styles.detail} maxFontSizeMultiplier={1.15}>
                {speed
                  ? "Get the most cards home in 2 minutes. Free undo."
                  : "First to two wins. Each undo costs 2 seconds."}
              </Text>
            </View>
            <View style={styles.tag}>
              <Image
                style={{ width: 26, height: 27 }}
                resizeMode="contain"
                source={
                  speed
                    ? require("../../../assets/club/timer.png")
                    : require("../../../assets/club/ranked.png")
                }
              />
              <Text style={styles.tagText}>{speed ? "Casual" : "Ranked"}</Text>
            </View>
          </PressableScale>
        </Animated.View>
      ))}
      <PressableScale onPress={onInvite} style={styles.friend}>
        <Text style={styles.label}>Challenge a friend</Text>
      </PressableScale>
    </View>
  );
}
const styles = StyleSheet.create({
  page: { paddingHorizontal: 18, gap: 22 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  heading: { fontFamily: "FredokaBold", color: colors.text, fontSize: 29, flex: 1 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#a87a3c",
    backgroundColor: "#140e10cc",
    justifyContent: "center",
    alignItems: "center",
  },
  poster: {
    height: 276,
    borderRadius: 28,
    borderWidth: 2,
    borderColor: "#a87a3c",
    overflow: "hidden",
  },
  red: {
    backgroundColor: "#b82c3b",
    backgroundImage: "radial-gradient(ellipse at 80% 40%,#d24a58,#b82c3b 45%,#7e1822)",
    boxShadow: "0 7px #5a1018,0 16px 22px #0005",
  },
  green: {
    backgroundColor: "#1d5459",
    backgroundImage: "radial-gradient(ellipse at 80% 40%,#2f777c,#1d5459 48%,#123235)",
    boxShadow: "0 7px #081a1c,0 16px 22px #0005",
  },
  print: { position: "absolute", width: 210, height: 210, left: -46, bottom: -60 },
  king: { position: "absolute", width: "55%", height: 301, right: 6, top: 20 },
  cool: { width: "59%", height: 278, right: -26, top: 28 },
  copy: { paddingLeft: 20, paddingTop: 22, width: "50%", gap: 9 },
  name: { fontFamily: "FredokaBold", fontSize: 34, lineHeight: 35, color: colors.text },
  detail: { ...type.body, fontSize: 17, lineHeight: 22, color: colors.text },
  tag: {
    position: "absolute",
    bottom: 20,
    left: 20,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 40,
    backgroundColor: colors.background,
    paddingHorizontal: 12,
  },
  tagText: { fontFamily: "FredokaBold", fontSize: 17, color: colors.text },
  friend: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.primary,
    justifyContent: "center",
    alignItems: "center",
    boxShadow: "0 5px #c9ae8c,0 11px 14px #0004",
  },
  label: { fontFamily: "FredokaBold", fontSize: 20, color: "#1b2435" },
});
