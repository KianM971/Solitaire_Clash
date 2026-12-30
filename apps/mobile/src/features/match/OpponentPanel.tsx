import { DECK_SIZE, foundationCount, tierFor } from "@solitaire-clash/shared";
import { StyleSheet, Text, View } from "react-native";
import { colors, maxScale, type } from "../../ui/theme.ts";
import { TierBadge } from "../rating/TierBadge.tsx";
import { MatchClock } from "./MatchClock";
import { OpponentBoardShape } from "./OpponentBoardShape.tsx";
import { SeriesCrowns } from "./SeriesScore.tsx";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** The opponent's name and live progress. Never shows card identities (CLAUDE.md §6). */
export function OpponentPanel({ session }: { session: MatchSession }) {
  const opponent = useMatchState(session, (state) => state.info?.opponents[0] ?? null);
  const progress = useMatchState(session, (state) =>
    opponent === null
      ? null
      : (state.progress.find((entry) => entry.playerId === opponent.playerId) ?? null),
  );
  const mine = useMatchState(session, (state) =>
    state.game ? foundationCount(state.game.history.state) : 0,
  );
  if (opponent === null) return null;

  const foundation = progress?.board.foundationCount ?? 0;
  const connected = progress?.connected ?? true;
  const tier = opponent.rating === null ? null : tierFor(opponent.rating);
  const rating = opponent.rating === null ? null : String(Math.round(opponent.rating));
  const meta = [opponent.title, tier?.name, rating].filter(Boolean);
  const spokenMeta = [opponent.title, tier?.name, rating && `rating ${rating}`].filter(Boolean);
  return (
    <View style={styles.panel}>
      <View style={styles.row}>
        <View style={styles.side}>
          <Text style={styles.name} maxFontSizeMultiplier={maxScale.tight}>
            You
          </Text>
          <SeriesCrowns session={session} player />
          <Score count={mine} player />
        </View>
        <MatchClock session={session} />
        <View style={styles.side}>
          <Text
            style={[styles.name, styles.right]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={maxScale.tight}
          >
            {opponent.displayName}
          </Text>
          <SeriesCrowns session={session} player={false} />
          <Score count={foundation} player={false} />
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.side}>
          <Text style={styles.lead} numberOfLines={2} maxFontSizeMultiplier={maxScale.tight}>
            {mine === foundation
              ? "All square!"
              : mine > foundation
                ? `You lead by ${mine - foundation}`
                : `Behind by ${foundation - mine}`}
          </Text>
        </View>
        {progress && (
          <View style={!connected && styles.faded}>
            <OpponentBoardShape board={progress.board} />
          </View>
        )}
        <View style={[styles.side, styles.identity]}>
          {tier && <TierBadge tier={tier} size={24} />}
          <Text
            style={styles.meta}
            maxFontSizeMultiplier={maxScale.tight}
            accessibilityLabel={
              !connected
                ? "Reconnecting"
                : opponent.isGhost
                  ? "Ghost, not a live player"
                  : spokenMeta.join(", ") || undefined
            }
          >
            {!connected ? "Reconnecting…" : opponent.isGhost ? "GHOST" : meta.join(" · ")}
          </Text>
        </View>
      </View>
    </View>
  );
}
function Score({ count, player }: { count: number; player: boolean }) {
  const color = player ? colors.accent : colors.opponent;
  return (
    <>
      <View style={[styles.score, !player && { justifyContent: "flex-end" }]}>
        <View
          style={{ width: 12, height: 12, borderRadius: player ? 6 : 1, backgroundColor: color }}
        />
        <Text style={styles.total} maxFontSizeMultiplier={1.2}>
          {count}
          <Text style={styles.limit}> / {DECK_SIZE}</Text>
        </Text>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={player ? "Your foundations" : "Opponent foundations"}
        accessibilityValue={{ min: 0, max: DECK_SIZE, now: count }}
        style={styles.bar}
      >
        <View
          style={{
            width: `${(count / DECK_SIZE) * 100}%` as `${number}%`,
            backgroundColor: color,
            height: 6,
          }}
        />
      </View>
    </>
  );
}
const styles = StyleSheet.create({
  panel: { gap: 5, paddingHorizontal: 5 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  side: { flex: 1 },
  name: { ...type.heading, color: colors.text },
  right: { textAlign: "right" },
  score: { flexDirection: "row", alignItems: "center", gap: 6 },
  total: { fontFamily: "FredokaSemiBold", fontSize: 24, color: colors.text },
  limit: { fontSize: 15 },
  bar: { height: 6, backgroundColor: "#061c20", borderRadius: 4, overflow: "hidden" },
  lead: { ...type.small, color: colors.warning },
  identity: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4 },
  meta: { ...type.small, fontSize: 12, color: colors.opponent, flexShrink: 1, textAlign: "right" },
  faded: { opacity: 0.4 },
});
