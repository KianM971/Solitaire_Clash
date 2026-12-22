import { StyleSheet, Text, View } from "react-native";
import { colors, maxScale } from "../../ui/theme.ts";
import { formatClock } from "./format.ts";
import { shownPenaltyMs } from "./optimistic.ts";
import { type MatchSession, useMatchState, useOwnNow, useServerNow } from "./useMatch.ts";

/**
 * The player's own clock: server time plus their undo penalties. Counts down to `endsAt`, or up if
 * the match has no time limit. In Ranked every undo moves it ahead (CLAUDE.md §6).
 */
export function MatchClock({ session }: { session: MatchSession }) {
  const info = useMatchState(session, (state) => state.info);
  const phase = useMatchState(session, (state) => state.phase);
  const now = useServerNow(session);
  const ownNow = useOwnNow(session);
  const penaltyMs = useMatchState(session, ({ game }) =>
    game === null || info === null ? 0 : shownPenaltyMs(game, info.rules.undoPenaltyMs),
  );
  if (info === null) return null;

  if (now < info.startsAt && phase === "playing") {
    return (
      <View style={styles.box}>
        <Text style={styles.label} maxFontSizeMultiplier={maxScale.tight}>
          Starts in
        </Text>
        <Text style={styles.time} maxFontSizeMultiplier={maxScale.tight}>
          {Math.ceil((info.startsAt - now) / 1000)}
        </Text>
      </View>
    );
  }

  const ended = phase === "ended";
  if (info.endsAt === null) {
    return (
      <View style={styles.box}>
        <Text style={styles.label} maxFontSizeMultiplier={maxScale.tight}>
          Time
        </Text>
        <Text style={styles.time} maxFontSizeMultiplier={maxScale.tight}>
          {ended ? "–" : formatClock(ownNow - info.startsAt, false)}
        </Text>
        <Penalty ms={penaltyMs} />
      </View>
    );
  }
  const left = info.endsAt - ownNow;
  return (
    <View style={styles.box}>
      <Text style={styles.label} maxFontSizeMultiplier={maxScale.tight}>
        Time left
      </Text>
      <Text
        style={[styles.time, left < 30_000 && !ended && styles.urgent]}
        maxFontSizeMultiplier={maxScale.tight}
      >
        {formatClock(ended ? 0 : left, true)}
      </Text>
      <Penalty ms={penaltyMs} />
    </View>
  );
}

/** How far undos have moved the clock ahead so far. */
function Penalty({ ms }: { ms: number }) {
  if (ms === 0) return null;
  const seconds = ms / 1000;
  return (
    <Text
      style={styles.penalty}
      maxFontSizeMultiplier={maxScale.tight}
      accessibilityLabel={`${seconds} seconds of undo penalty`}
    >
      +{seconds} s undo
    </Text>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", minWidth: 72 },
  label: { fontSize: 11, color: colors.textDim, textTransform: "uppercase" },
  time: { fontSize: 22, fontWeight: "500", color: colors.text, fontVariant: ["tabular-nums"] },
  penalty: { fontSize: 11, fontWeight: "500", color: colors.warning },
  urgent: { color: colors.negative },
});
