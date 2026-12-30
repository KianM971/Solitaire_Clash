import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { MatchDevHooks } from "../../net/transport.ts";
import { colors } from "../../ui/theme.ts";

/** What the fake server offers beyond the shared `MatchDevHooks`. */
interface SeriesDevHooks {
  opponentGivesUp(): void;
  opponentLeaves(): void;
  startNextGame(): void;
  stopServer(): void;
}

function hasSeriesHooks(dev: MatchDevHooks): dev is MatchDevHooks & SeriesDevHooks {
  return "opponentGivesUp" in dev;
}

/** Fake-server controls for development builds only. Renders nothing in release builds. */
export function DevPanel({ dev }: { dev: MatchDevHooks | null }) {
  const [open, setOpen] = useState(false);
  if (!__DEV__ || process.env.EXPO_PUBLIC_DEV_TOOLS !== "1" || dev === null) return null;

  const actions: [string, () => void][] = [
    ["Reject next move or undo", () => dev.rejectNextMove()],
    ["Drop 3 s", () => dev.dropConnection(3000)],
    ["Drop past grace", () => dev.dropConnection(dev.reconnectGraceMs + 2000)],
    ["Opponent drops 3 s", () => dev.dropOpponent(3000)],
    ["Opponent clears, 20 s left", () => dev.clearOpponent(20_000)],
    ["Force timeout", () => dev.forceTimeout()],
    ["Opponent forfeits", () => dev.dropOpponent(dev.reconnectGraceMs + 2000)],
    ...(hasSeriesHooks(dev)
      ? ([
          ["Opponent gives up", () => dev.opponentGivesUp()],
          ["Opponent leaves", () => dev.opponentLeaves()],
          ["Next game now", () => dev.startNextGame()],
          ["Server stops", () => dev.stopServer()],
        ] satisfies [string, () => void][])
      : []),
    ["Placement", () => dev.setRating("placement")],
    ["Last placement", () => dev.setRating("lastPlacement")],
    ["Win promotes", () => dev.setRating("beforePromotion")],
    ["Loss demotes", () => dev.setRating("beforeDemotion")],
  ];
  return (
    <View style={styles.panel}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button">
        <Text style={styles.toggle}>{open ? "Hide dev tools" : "Dev tools"}</Text>
      </Pressable>
      {open && (
        <View style={styles.actions}>
          {actions.map(([label, run]) => (
            <Pressable key={label} style={styles.action} onPress={run} accessibilityRole="button">
              <Text style={styles.actionText}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { paddingHorizontal: 8, paddingVertical: 4, gap: 6 },
  toggle: { color: colors.warning, fontSize: 12, fontWeight: "500" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  action: {
    backgroundColor: colors.surfaceRaised,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  actionText: { color: colors.text, fontSize: 12 },
});
