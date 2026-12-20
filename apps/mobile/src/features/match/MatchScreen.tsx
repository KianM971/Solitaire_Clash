import { useLocalSearchParams, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ConnectOptions } from "../../net/connect.ts";
import { DevPanel } from "./DevPanel.tsx";
import { MatchClock } from "./MatchClock.tsx";
import { MatchEndOverlay } from "./MatchEndOverlay.tsx";
import { ReconnectBanner, RejectionNotice } from "./MatchNotices.tsx";
import { OpponentPanel } from "./OpponentPanel.tsx";
import { PlaceholderBoard } from "./PlaceholderBoard.tsx";
import { type MatchSession, useMatchSession, useMatchState, useServerNow } from "./useMatch.ts";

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
  const session = useMatchSession(useFakeOptions());
  return (
    <MatchScreenFrame>
      {session === null ? <Searching /> : <MatchView session={session} />}
    </MatchScreenFrame>
  );
}

export function MatchScreenFrame({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      {children}
    </SafeAreaView>
  );
}

/** The match itself, for any session: the queue's (above) or a friend match's (invite screens). */
export function MatchView({ session }: { session: MatchSession }) {
  const router = useRouter();
  const phase = useMatchState(session, (state) => state.phase);
  const info = useMatchState(session, (state) => state.info);
  const game = useMatchState(session, (state) => state.game);
  const connection = useMatchState(session, (state) => state.connection);
  const restoring = useMatchState(session, (state) => state.restoring);
  const failure = useMatchState(session, (state) => state.failure);
  const now = useServerNow(session, 500);

  const goHome = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const confirmLeave = () => {
    if (phase === "ended") {
      goHome();
      return;
    }
    Alert.alert("Leave the match?", "Leaving a running match counts as a loss.", [
      { text: "Stay", style: "cancel" },
      {
        text: "Leave",
        style: "destructive",
        onPress: () => {
          session.client.leave();
          goHome();
        },
      },
    ]);
  };

  if (phase === "searching" || phase === "idle" || info === null || game === null) {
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

  const playable =
    phase === "playing" && connection === "connected" && !restoring && now >= info.startsAt;
  return (
    <View style={styles.match}>
      <ReconnectBanner session={session} />
      <View style={styles.header}>
        <Pressable onPress={confirmLeave} accessibilityRole="button" hitSlop={12}>
          <Text style={styles.leave}>{phase === "ended" ? "Close" : "Leave"}</Text>
        </Pressable>
        <Text style={styles.mode}>{info.mode.toUpperCase()}</Text>
        <MatchClock session={session} />
      </View>
      <View style={styles.opponent}>
        <OpponentPanel session={session} />
      </View>
      {/* The player's own board sits low on the screen, within thumb reach. */}
      <View style={styles.boardArea}>
        <PlaceholderBoard
          view={game.view}
          pendingReveal={game.pendingReveal}
          disabled={!playable}
          onMove={(move) => session.client.play(move)}
        />
      </View>
      <DevPanel dev={session.dev} />
      <RejectionNotice session={session} />
      <MatchEndOverlay session={session} onDone={goHome} />
    </View>
  );
}

function Searching({ onCancel, onInvite }: { onCancel?: () => void; onInvite?: () => void }) {
  return (
    <View style={styles.searching}>
      <ActivityIndicator color="#fff" />
      <Text style={styles.searchingText}>Finding a match…</Text>
      {onInvite !== undefined && (
        <Pressable style={styles.invite} onPress={onInvite} accessibilityRole="button">
          <Text style={styles.inviteText}>Invite a friend instead</Text>
        </Pressable>
      )}
      {onCancel !== undefined && (
        <Pressable onPress={onCancel} accessibilityRole="button">
          <Text style={styles.leave}>Cancel</Text>
        </Pressable>
      )}
    </View>
  );
}

function ConnectionFailed({ onClose }: { onClose: () => void }) {
  return (
    <View style={styles.searching}>
      <Text style={styles.searchingText}>Couldn't reach the game server.</Text>
      <Text style={styles.hint}>Check your connection and try again.</Text>
      <Pressable onPress={onClose} accessibilityRole="button">
        <Text style={styles.leave}>Close</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#1f6b45" },
  match: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  leave: { color: "#fff", fontSize: 15, fontWeight: "600" },
  mode: { color: "#c9e3d2", fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  opponent: { paddingHorizontal: 8 },
  boardArea: { flex: 1, justifyContent: "flex-end", paddingTop: 12 },
  searching: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  searchingText: { color: "#fff", fontSize: 16 },
  hint: { color: "#c9e3d2", fontSize: 14 },
  invite: {
    backgroundColor: "#fff",
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 20,
  },
  inviteText: { color: "#1f6b45", fontWeight: "700", fontSize: 15 },
});
