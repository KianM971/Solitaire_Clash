import { foundationCount } from "@solitaire-clash/shared";
import { useEffect, useRef, useState } from "react";
import { Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, ZoomIn } from "react-native-reanimated";
import { PressableScale } from "../../ui/PressableScale";
import { colors, type } from "../../ui/theme";
import { type MatchSession, useMatchState } from "./useMatch";

const choices = [
  { text: "Nice move", image: require("../../../assets/club/cool.png") },
  { text: "Too slow!", image: require("../../../assets/club/sleepy.png") },
];
/** Local only until reactions exist in the match protocol. */
export function Reactions() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!message && !open) return;
    const timer = setTimeout(
      () => {
        setMessage(null);
        setOpen(false);
      },
      open ? 5000 : 1700,
    );
    return () => clearTimeout(timer);
  }, [message, open]);
  return (
    <View>
      <PressableScale
        accessibilityLabel="Preview reactions on this phone"
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        onPress={() => {
          setOpen(!open);
          setMessage(null);
        }}
      >
        <Image
          source={require("../../../assets/club/emotes.png")}
          style={{ width: 32, height: 30 }}
        />
      </PressableScale>
      <Modal visible={open} transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable
            accessibilityLabel="Close reactions"
            accessibilityRole="button"
            onPress={() => setOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <Animated.View entering={FadeInDown.duration(180)} style={styles.menu}>
            <Text style={styles.note}>Only on this phone</Text>
            <View style={styles.row}>
              {choices.map(({ text, image }) => (
                <PressableScale
                  key={text}
                  onPress={() => {
                    setOpen(false);
                    setMessage(text);
                  }}
                  style={{ alignItems: "center" }}
                >
                  <Image source={image} style={styles.king} resizeMode="contain" />
                  <Text style={styles.text}>{text}</Text>
                </PressableScale>
              ))}
            </View>
          </Animated.View>
        </View>
      </Modal>
      {message && (
        <Animated.View
          pointerEvents="none"
          style={[styles.menu, styles.toast]}
          entering={ZoomIn.duration(160)}
        >
          <Text style={styles.text}>{message}</Text>
        </Animated.View>
      )}
    </View>
  );
}

/** A visual streak of successive moves to the foundations. No points or rewards. */
export function RunBadge({ session }: { session: MatchSession }) {
  const view = useMatchState(session, (state) => state.game?.history.state);
  const total = view ? foundationCount(view) : 0;
  const moves = view?.moveCount ?? 0;
  const previous = useRef({ total, moves });
  const [run, setRun] = useState(0);
  useEffect(() => {
    const last = previous.current;
    if (moves === last.moves && total === last.total) return;
    previous.current = { moves, total };
    setRun((n) => (moves === last.moves + 1 && total === last.total + 1 ? n + 1 : 0));
  }, [moves, total]);
  if (run < 2) return null;
  return (
    <Animated.View
      entering={ZoomIn.duration(180)}
      key={run}
      style={[styles.run, run > 2 && styles.hot]}
    >
      <Text maxFontSizeMultiplier={1.2} style={styles.combo}>
        ×{run}
      </Text>
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.scrim,
  },
  toast: {
    position: "absolute",
    top: 36,
    right: 0,
  },
  menu: {
    padding: 12,
    borderRadius: 18,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: "#a87a3c",
    gap: 8,
    width: 196,
  },
  note: { ...type.small, color: "#664731", textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "space-around" },
  king: { width: 52, height: 66 },
  text: { ...type.small, color: "#341b24", textAlign: "center" },
  run: {
    paddingHorizontal: 14,
    borderRadius: 18,
    justifyContent: "center",
    borderColor: "#a87a3c",
    borderWidth: 2,
    marginRight: "auto",
    backgroundColor: "#25151b",
  },
  hot: { borderColor: colors.warning, boxShadow: "0 0 7px #ffcf7780" },
  combo: { ...type.title, color: colors.warning },
});
