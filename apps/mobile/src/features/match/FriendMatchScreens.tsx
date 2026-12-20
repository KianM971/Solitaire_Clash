/**
 * Friend matches: the host shares an invite and waits; the friend opens the link and joins. Once
 * the server sends `matchFound`, both see the normal match screen. Friend matches are unrated and
 * follow the same rules as any server match: the server decides the outcome, there is no undo, and
 * there are no power-ups (the contract does not carry the chosen mode of a friend match yet).
 */
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { createInviteApi } from "../../net/connect.ts";
import { type Invite, InviteError } from "../../net/invite/inviteApi.ts";
import { isInviteCode } from "../../net/invite/inviteLink.ts";
import { MatchScreenFrame, MatchView } from "./MatchScreen.tsx";
import { type FriendOpening, useFriendSession } from "./useFriendSession.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

export function FriendInviteScreen() {
  const [api] = useState(() => createInviteApi());
  const state = useFriendSession(async (): Promise<FriendOpening> => {
    const { invite, connection } = await api.createInvite();
    return { invite, connection };
  });
  return <FriendMatch state={state} waitingText="Waiting for your friend to join…" />;
}

export function FriendJoinScreen({ code }: { code: string }) {
  const [api] = useState(() => createInviteApi());
  const state = useFriendSession(async (): Promise<FriendOpening> => {
    if (!isInviteCode(code)) throw new InviteError("invalidCode");
    return { connection: await api.joinInvite(code), invite: null };
  });
  return <FriendMatch state={state} waitingText="Joining your friend's match…" />;
}

function FriendMatch({
  state,
  waitingText,
}: {
  state: ReturnType<typeof useFriendSession>;
  waitingText: string;
}) {
  return (
    <MatchScreenFrame>
      {state.status === "opening" && <Waiting text="Setting up the match…" invite={null} />}
      {state.status === "failed" && <Problem message={state.message} />}
      {state.status === "ready" && (
        <ReadyFriendMatch session={state.session} invite={state.invite} waitingText={waitingText} />
      )}
    </MatchScreenFrame>
  );
}

function ReadyFriendMatch({
  session,
  invite,
  waitingText,
}: {
  session: MatchSession;
  invite: Invite | null;
  waitingText: string;
}) {
  const phase = useMatchState(session, (state) => state.phase);
  const connection = useMatchState(session, (state) => state.connection);
  if (phase === "playing" || phase === "ended") return <MatchView session={session} />;
  if (connection === "closed") {
    return <Problem message="The connection to the game server was lost. Please try again." />;
  }
  return <Waiting text={waitingText} invite={invite} />;
}

function Waiting({ text, invite }: { text: string; invite: Invite | null }) {
  const router = useRouter();
  const [shareFailed, setShareFailed] = useState(false);
  const share = async () => {
    if (invite === null) return;
    setShareFailed(false);
    try {
      await Share.share({ message: `Race me in Solitaire Clash! ${invite.link}` });
    } catch {
      setShareFailed(true);
    }
  };
  return (
    <View style={styles.center}>
      {invite !== null && (
        <View style={styles.inviteCard}>
          <Text style={styles.label}>Invite code</Text>
          <Text style={styles.code} selectable accessibilityLabel={`Invite code ${invite.code}`}>
            {invite.code}
          </Text>
          <Pressable style={styles.button} onPress={share} accessibilityRole="button">
            <Text style={styles.buttonText}>Share invite</Text>
          </Pressable>
          {shareFailed && (
            <Text style={styles.hint}>Couldn't open sharing. Send the code instead.</Text>
          )}
        </View>
      )}
      <ActivityIndicator color="#fff" />
      <Text style={styles.text}>{text}</Text>
      <Pressable onPress={() => goHome(router)} accessibilityRole="button" hitSlop={12}>
        <Text style={styles.link}>Cancel</Text>
      </Pressable>
    </View>
  );
}

function Problem({ message }: { message: string }) {
  const router = useRouter();
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <Text style={styles.text}>{message}</Text>
      <Pressable onPress={() => goHome(router)} accessibilityRole="button" hitSlop={12}>
        <Text style={styles.link}>Close</Text>
      </Pressable>
    </View>
  );
}

function goHome(router: ReturnType<typeof useRouter>) {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 24 },
  inviteCard: {
    backgroundColor: "rgba(0,0,0,0.25)",
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
    width: "100%",
    maxWidth: 360,
  },
  label: { color: "#c9e3d2", fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  code: { color: "#fff", fontSize: 32, fontWeight: "800", letterSpacing: 4 },
  button: {
    marginTop: 8,
    backgroundColor: "#fff",
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 24,
  },
  buttonText: { color: "#1f6b45", fontWeight: "700", fontSize: 16 },
  text: { color: "#fff", fontSize: 16, textAlign: "center" },
  hint: { color: "#f5c542", fontSize: 13, textAlign: "center" },
  link: { color: "#fff", fontSize: 15, fontWeight: "600" },
});
