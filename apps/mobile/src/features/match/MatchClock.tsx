import { StyleSheet, Text, View } from "react-native";
import { colors } from "../../ui/theme.ts";
import { formatClock } from "./format.ts";
import { type MatchSession, useMatchState, useServerNow } from "./useMatch.ts";

/** Counts down to `endsAt` in server time, or counts up when the match has no time limit. */
export function MatchClock({ session }: { session: MatchSession }) {
  const info = useMatchState(session, (state) => state.info);
  const phase = useMatchState(session, (state) => state.phase);
  const now = useServerNow(session);
  if (info === null) return null;

  if (now < info.startsAt && phase === "playing") {
    return (
      <View style={styles.box}>
        <Text style={styles.label}>Starts in</Text>
        <Text style={styles.time}>{Math.ceil((info.startsAt - now) / 1000)}</Text>
      </View>
    );
  }

  const ended = phase === "ended";
  if (info.endsAt === null) {
    return (
      <View style={styles.box}>
        <Text style={styles.label}>Time</Text>
        <Text style={styles.time}>{ended ? "–" : formatClock(now - info.startsAt, false)}</Text>
      </View>
    );
  }
  const left = info.endsAt - now;
  return (
    <View style={styles.box}>
      <Text style={styles.label}>Time left</Text>
      <Text style={[styles.time, left < 30_000 && !ended && styles.urgent]}>
        {formatClock(ended ? 0 : left, true)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", minWidth: 72 },
  label: { fontSize: 11, color: colors.textDim, textTransform: "uppercase" },
  time: { fontSize: 22, fontWeight: "700", color: colors.text, fontVariant: ["tabular-nums"] },
  urgent: { color: colors.negative },
});
