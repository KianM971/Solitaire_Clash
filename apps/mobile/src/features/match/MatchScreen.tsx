import { isCleared, type MatchFormat, type Move, revealCount } from "@solitaire-clash/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useEffect } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { giveFeedback } from "../../lib/feedback.ts";
import { haptic } from "../../lib/haptics.ts";
import { preloadSounds } from "../../lib/sound.ts";
import { type ConnectOptions, connectToMatch, hasPublicQueue } from "../../net/connect.ts";
import { Button } from "../../ui/Button.tsx";
import { colors, maxScale, type } from "../../ui/theme.ts";
import { Board } from "../board/Board.tsx";
import { feedbackForMove } from "../board/feedback.ts";
import { TableBackground } from "../board/TableBackground";
import { CountdownOverlay } from "./CountdownOverlay.tsx";
import { DevPanel } from "./DevPanel.tsx";
import { FORMAT_TEXT } from "./format.ts";
import { MatchEndOverlay } from "./MatchEndOverlay.tsx";
import { PlayOnBanner, ReconnectBanner, RejectionNotice } from "./MatchNotices.tsx";
import { OpponentPanel } from "./OpponentPanel.tsx";
import { undosLeft } from "./optimistic.ts";
import { QueueScene } from "./QueueScene";
import { Reactions, RunBadge } from "./Reactions";
import { type MatchSession, useMatchSession, useMatchState, useServerNow } from "./useMatch.ts";
import { useMatchAutoComplete } from "./useMatchAutoComplete.ts";

/**
 * Fake-server settings from the route, for trying things out: `/match?ghost=1&limit=none`.
 * `limit` is in seconds. Real time controls per mode are still an open decision (§16).
 */
function useFakeOptions(): ConnectOptions {
  const params = useLocalSearchParams<{ ghost?: string; limit?: string }>();
  const limit = params.limit === undefined ? undefined : Number(params.limit);
  return {
    fake: {
      server: {
        ...(params.limit === "none" ? { timeLimitMs: null } : {}),
        ...(limit !== undefined && Number.isFinite(limit) ? { timeLimitMs: limit * 1000 } : {}),
        bot: params.ghost === "1" ? { isGhost: true, displayName: "Ghost of a past game" } : {},
      },
    },
  };
}

export function MatchScreen() {
  return <MatchScreenFrame>{hasPublicQueue() ? <QueueMatch /> : <NoQueue />}</MatchScreenFrame>;
}

function QueueMatch() {
  const options = useFakeOptions();
  const session = useMatchSession(() => connectToMatch(options), "ranked");
  return session === null ? <Searching /> : <MatchView session={session} />;
}

/** The real server has only friend matches so far. */
function NoQueue() {
  const router = useRouter();
  return (
    <View style={styles.searching}>
      <Text style={styles.searchingText}>Only friend matches work on this server for now.</Text>
      <Button label="Play a friend" kind="primary" onPress={() => router.replace("/invite")} />
      <Button
        label="Close"
        kind="plain"
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />
    </View>
  );
}

export function MatchScreenFrame({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      {children}
    </SafeAreaView>
  );
}

/** The match itself, for any session: the queue's (above), a friend match's or the first race's. */
export function MatchView({
  session,
  format = null,
  hint = null,
}: {
  session: MatchSession;
  /** For friend matches, where the host chose it. */
  format?: MatchFormat | null;
  /** Shown in the bottom bar, next to Undo. */
  hint?: ReactNode;
}) {
  const router = useRouter();
  const phase = useMatchState(session, (state) => state.phase);
  const info = useMatchState(session, (state) => state.info);
  const game = useMatchState(session, (state) => state.game);
  const connection = useMatchState(session, (state) => state.connection);
  const restoring = useMatchState(session, (state) => state.restoring);
  const finished = useMatchState(session, (state) => state.finished);
  const failure = useMatchState(session, (state) => state.failure);
  const outcome = useMatchState(session, (state) => state.outcome);
  const opponentCleared = useMatchState(session, (state) =>
    state.progress.some((entry) => entry.clearedAt !== null),
  );
  const now = useServerNow(session, 500);
  useEffect(() => preloadSounds(), []);

  const view = game?.history.state ?? null;
  /** This player's game is over, but the opponent may still be playing. */
  const done = finished || (view !== null && isCleared(view));
  const online = connection === "connected" && !restoring;
  const playable = phase === "playing" && online && !done && info !== null && now >= info.startsAt;
  const play = (move: Move, alternatives: readonly Move[] = []) => {
    const played = session.client.play(move, alternatives);
    // Clearing the deal is not a win yet: the result screen plays that sound.
    if (played === "applied" && view !== null) {
      giveFeedback(feedbackForMove(move, revealCount(view, move), false));
    }
    return played === "applied" || played === "buffered";
  };
  const autoComplete = useMatchAutoComplete(session, playable, play);

  const goHome = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const leave = () => {
    session.client.leave();
    goHome();
  };
  const resign = () => {
    // The connection can drop, or the match can end, while the question is open.
    if (session.client.resign() || session.client.store.getState().phase === "ended") return;
    Alert.alert("Couldn't resign", "You are not connected to the match right now.");
  };
  // Resigning keeps the connection, so the result screen follows.
  const confirmResign = () =>
    Alert.alert("Resign?", "You lose this match.", [
      { text: "Play on", style: "cancel" },
      { text: "Resign", style: "destructive", onPress: resign },
    ]);
  const confirmLeave = (message: string) =>
    Alert.alert("Leave the match?", message, [
      { text: "Stay", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: leave },
    ]);

  if (
    phase === "searching" ||
    phase === "idle" ||
    info === null ||
    game === null ||
    view === null
  ) {
    if (connection === "closed" && failure !== null) {
      return <ConnectionFailed onClose={goHome} />;
    }
    return (
      <Searching
        onCancel={goHome}
        // Leaves the queue (not a forfeit: no match yet) for a friend match.
        onInvite={info === null ? () => router.replace("/invite") : undefined}
      />
    );
  }

  const { undo, undoPenaltyMs } = info.rules;
  const undoLastMove = () => {
    const undone = session.client.undo();
    if (undone !== "notRunning" && undone !== "nothingToUndo") haptic("undo");
  };
  return (
    <View style={styles.match}>
      <TableBackground />
      <ReconnectBanner session={session} />
      <View style={styles.header}>
        {phase === "ended" ? (
          <HeaderButton label="Close" onPress={goHome} />
        ) : done ? (
          <HeaderButton
            label="Leave"
            onPress={() => confirmLeave("Your game is over, so your result stands.")}
          />
        ) : online ? (
          <HeaderButton label="Resign" onPress={confirmResign} />
        ) : (
          <HeaderButton
            label="Leave"
            onPress={() => confirmLeave("Leaving a running match counts as a loss.")}
          />
        )}
        <Text style={styles.mode} maxFontSizeMultiplier={maxScale.tight}>
          {(format === "timeLimit" ? FORMAT_TEXT[format].name : info.mode).toUpperCase()}
        </Text>
        {phase === "playing" && <Reactions />}
      </View>
      <View style={styles.opponent}>
        <OpponentPanel session={session} />
      </View>
      {/* The player's own board sits low on the screen, within thumb reach. */}
      <View style={styles.boardArea}>
        <Board
          continuousTable
          state={view}
          viewKeys={game.viewKeys}
          dealKey={info.matchId}
          onMove={play}
          disabled={!playable || autoComplete.running}
          celebrate={outcome === "win" && isCleared(view)}
        />
      </View>
      <View style={styles.toolbar}>
        <PlayOnBanner session={session} />
        {!done && !opponentCleared && !hint && !autoComplete.available && (
          <RunBadge session={session} />
        )}
        {hint}
        {autoComplete.available && !autoComplete.running && (
          <Button
            label="Auto-complete"
            inBar
            kind="primary"
            disabled={!playable}
            onPress={autoComplete.start}
          />
        )}
        {/* With both, there is no room for the countdown once the opponent has cleared. */}
        {undo && !(autoComplete.available && opponentCleared) && (
          <Button
            inBar
            label={undoPenaltyMs === 0 ? "Undo" : `Undo (+${undoPenaltyMs / 1000} s)`}
            disabled={!playable || autoComplete.running || undosLeft(game) === 0}
            onPress={undoLastMove}
          />
        )}
      </View>
      <DevPanel dev={session.dev} />
      <RejectionNotice session={session} />
      <CountdownOverlay
        session={session}
        caption={format === null ? undefined : FORMAT_TEXT[format].name}
      />
      <MatchEndOverlay session={session} onDone={goHome} />
    </View>
  );
}

function HeaderButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={12}>
      <Text style={styles.leave} maxFontSizeMultiplier={maxScale.tight}>
        {label}
      </Text>
    </Pressable>
  );
}

function Searching({ onCancel, onInvite }: { onCancel?: () => void; onInvite?: () => void }) {
  return (
    <View style={styles.searching}>
      <QueueScene />
      {onInvite !== undefined && <Button label="Invite a friend instead" onPress={onInvite} />}
      {onCancel !== undefined && <Button label="Cancel" kind="plain" onPress={onCancel} />}
    </View>
  );
}

function ConnectionFailed({ onClose }: { onClose: () => void }) {
  return (
    <View style={styles.searching}>
      <Text style={styles.searchingText}>Couldn't reach the game server.</Text>
      <Text style={styles.hint}>Check your connection and try again.</Text>
      <Button label="Close" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  match: { flex: 1 },
  header: {
    backgroundColor: colors.background,
    zIndex: 5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 3,
  },
  leave: { ...type.heading, color: colors.text },
  mode: { ...type.small, color: colors.textDim, letterSpacing: 1 },
  opponent: {
    paddingHorizontal: 8,
    backgroundColor: colors.background,
    borderBottomWidth: 3,
    borderColor: "#a87a3c",
    paddingBottom: 8,
  },
  boardArea: { flex: 1, paddingTop: 5 },
  /** On the right, within reach of the thumb. */
  toolbar: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    minHeight: 72,
    padding: 12,
  },
  searching: {
    flex: 1,
    paddingBottom: 10,
    backgroundImage: "radial-gradient(ellipse at 50% 34%,#532629,#140e10 72%)",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  searchingText: { color: colors.text, fontSize: 16, textAlign: "center" },
  hint: { color: colors.textDim, fontSize: 14 },
});
