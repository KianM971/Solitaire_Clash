import { isCleared } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import { colors, maxScale } from "../../ui/theme.ts";
import { CountdownClock, clockStyles } from "../time-limit/CountdownClock.tsx";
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
  /** This player's game is over, but the opponent may still be playing. */
  const done = useMatchState(
    session,
    ({ finished, game }) => finished || (game !== null && isCleared(game.history.state)),
  );
  const now = useServerNow(session);
  // Often enough for the last seconds to pulse on time.
  const ownNow = useOwnNow(session, 100);
  const penaltyMs = useMatchState(session, ({ game }) =>
    game === null || info === null ? 0 : shownPenaltyMs(game, info.rules.undoPenaltyMs),
  );
  if (info === null) return null;

  if (now < info.startsAt && phase === "playing") {
    return (
      <View style={clockStyles.box}>
        <Text style={clockStyles.label} maxFontSizeMultiplier={maxScale.tight}>
          Starts in
        </Text>
        <Text style={clockStyles.time} maxFontSizeMultiplier={maxScale.tight}>
          {Math.ceil((info.startsAt - now) / 1000)}
        </Text>
      </View>
    );
  }

  const ended = phase === "ended";
  if (info.endsAt === null) {
    return (
      <View style={clockStyles.box}>
        <Text style={clockStyles.label} maxFontSizeMultiplier={maxScale.tight}>
          Time
        </Text>
        <Text style={clockStyles.time} maxFontSizeMultiplier={maxScale.tight}>
          {ended ? "–" : formatClock(ownNow - info.startsAt, false)}
        </Text>
        <Penalty ms={penaltyMs} />
      </View>
    );
  }
  return (
    <CountdownClock leftMs={ended ? 0 : info.endsAt - ownNow} running={!ended && !done}>
      <Penalty ms={penaltyMs} />
    </CountdownClock>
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
  penalty: { fontSize: 11, fontWeight: "500", color: colors.warning },
});
