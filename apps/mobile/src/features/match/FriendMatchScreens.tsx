/**
 * Friend matches: the host shares an invite and waits; the friend opens the link and joins. Once
 * the server sends `matchFound`, both see the normal match screen. Friend matches are unrated and
 * follow the same rules as any server match: the server decides the outcome, there is no undo, and
 * there are no power-ups (the contract does not carry the chosen mode of a friend match yet).
 */
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Share, StyleSheet, Text, View } from "react-native";
import { createInviteApi } from "../../net/connect.ts";
import { type Invite, InviteError } from "../../net/invite/inviteApi.ts";
import { isInviteCode } from "../../net/invite/inviteLink.ts";
import { Button } from "../../ui/Button.tsx";
import { colors, radius } from "../../ui/theme.ts";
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
          <Button label="Share invite" kind="primary" onPress={share} />
          {shareFailed && (
            <Text style={styles.hint}>Couldn't open sharing. Send the code instead.</Text>
          )}
        </View>
      )}
      <ActivityIndicator color={colors.accent} />
      <Text style={styles.text}>{text}</Text>
      <Button label="Cancel" kind="plain" onPress={() => goHome(router)} />
    </View>
  );
}

function Problem({ message }: { message: string }) {
  const router = useRouter();
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <Text style={styles.text}>{message}</Text>
      <Button label="Close" onPress={() => goHome(router)} />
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
    backgroundColor: colors.surface,
    borderRadius: radius.large,
    padding: 20,
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
    width: "100%",
    maxWidth: 360,
  },
  label: { color: colors.textDim, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  code: { color: colors.text, fontSize: 32, fontWeight: "800", letterSpacing: 4 },
  text: { color: colors.text, fontSize: 16, textAlign: "center" },
  hint: { color: colors.warning, fontSize: 13, textAlign: "center" },
});
