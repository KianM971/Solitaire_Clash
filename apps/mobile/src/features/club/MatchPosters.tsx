import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Button } from "../../ui/Button";
import { PressableScale } from "../../ui/PressableScale";
import { SheetHeader } from "../../ui/SheetHeader";
import { colors, type } from "../../ui/theme";
import { ModeDock } from "../home/ModeDock";
import { FIRST_SELECTED, MODES, type Mode } from "../home/modes";

export function MatchPosters({
  onPlay,
  onClose,
  onInvite,
}: {
  onPlay: (mode: Mode) => void;
  onClose: () => void;
  onInvite: () => void;
}) {
  const [chips, setChips] = useState(false);
  const [selected, setSelected] = useState(FIRST_SELECTED);
  return (
    <View style={styles.page}>
      <SheetHeader title="Pick your match" onBack={onClose} />
      {chips ? (
        <ModeDock selected={selected} onSelect={setSelected} onPlay={onPlay} />
      ) : (
        <>
          {(["oneVsOne", "timeLimit"] as const).map((id, index) => {
            const mode = MODES.find((m) => m.id === id);
            if (!mode) return null;
            const speed = id === "timeLimit";
            return (
              <Animated.View key={id} entering={FadeInDown.delay(index * 75).duration(360)}>
                <PressableScale
                  onPress={() => onPlay(mode)}
                  accessibilityLabel={`${mode.name}. ${mode.detail}`}
                  style={[styles.poster, speed ? styles.green : styles.red]}
                >
                  <Image
                    source={
                      speed
                        ? require("../../../assets/club/cool.png")
                        : require("../../../assets/club/spades.png")
                    }
                    style={styles.king}
                    resizeMode="contain"
                  />
                  <View style={styles.trim} />
                  <View style={styles.copy}>
                    <Text style={styles.title} maxFontSizeMultiplier={1.3}>
                      {speed ? "Speed round" : "1v1"}
                    </Text>
                    <Text style={styles.detail}>
                      {speed
                        ? "Get the most cards home in 2 minutes. Free undo."
                        : "Same deal. First to clear all 52 cards wins."}
                    </Text>
                    <Text style={styles.tag}>{speed ? "Casual" : "Head to head"}</Text>
                  </View>
                </PressableScale>
              </Animated.View>
            );
          })}
          <Button kind="primary" label="Challenge a friend" onPress={onInvite} />
          <View style={styles.row}>
            {MODES.filter((m) => m.id === "solo" || m.id === "bestOf3").map((m) => (
              <View key={m.id} style={{ flex: 1 }}>
                <Button
                  label={m.ready ? m.name : `${m.name} · Coming soon`}
                  disabled={!m.ready}
                  onPress={() => onPlay(m)}
                />
              </View>
            ))}
          </View>
        </>
      )}
      <Button
        kind="plain"
        label={chips ? "Show posters" : "Swipe through modes"}
        onPress={() => setChips(!chips)}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, gap: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  poster: {
    borderRadius: 28,
    borderColor: "#a87a3c",
    borderWidth: 2,
    overflow: "hidden",
    boxShadow: "0 6px #0c070a",
    minHeight: 206,
  },
  red: { backgroundImage: "radial-gradient(ellipse at 80% 40%,#d24a58,#b82c3b 45%,#7e1822)" },
  green: { backgroundImage: "radial-gradient(ellipse at 80% 40%,#2f777c,#1d5459 48%,#123235)" },
  king: { position: "absolute", width: "50%", height: "114%", right: 0, top: "6%" },
  trim: {
    position: "absolute",
    inset: 6,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#ffdc9344",
  },
  copy: { width: "54%", paddingLeft: 20, paddingVertical: 20, gap: 8 },
  title: { ...type.title, fontSize: 32, color: colors.text },
  detail: { ...type.body, color: colors.text },
  tag: {
    ...type.small,
    alignSelf: "flex-start",
    padding: 9,
    marginTop: 8,
    color: colors.text,
    backgroundColor: colors.background,
    borderRadius: 14,
    overflow: "hidden",
  },
});
