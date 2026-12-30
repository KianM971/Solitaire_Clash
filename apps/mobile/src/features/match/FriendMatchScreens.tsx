/**
 * Friend matches: the host shares an invite and waits; the friend opens the link and joins. Once
 * the server sends `matchFound`, both see the normal match screen. Friend matches are unrated and
 * follow the same rules as any server match: the server decides the outcome. Undo costs no time
 * there, and there are no power-ups.
 */
import type { MatchFormat } from "@solitaire-clash/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { createInviteApi, usesGuestLogin } from "../../net/connect.ts";
import { guestName, isGuestName, setGuestName } from "../../net/guestLogin.ts";
import { type Invite, inviteReasonText } from "../../net/invite/inviteApi.ts";
import { inviteMessage, readInviteCode } from "../../net/invite/inviteLink.ts";
import { Button } from "../../ui/Button.tsx";
import { colors, MAX_CONTENT_WIDTH, maxScale, radius, type } from "../../ui/theme.ts";
import { FORMAT_TEXT } from "./format.ts";
import { OtherFormatNotice } from "./MatchNotices.tsx";
import { MatchScreenFrame, MatchView } from "./MatchScreen.tsx";
import { type FriendOpening, useFriendSession } from "./useFriendSession.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/**
 * Where a friend match starts: make an invite, or type or paste the code of a friend's. The format
 * was chosen before and is for the invite only: whoever joins plays what the host chose.
 */
export function FriendStartScreen({ format }: { format: MatchFormat }) {
  const router = useRouter();
  const [hosting, setHosting] = useState(false);
  const [askName] = useState(() => usesGuestLogin());
  const [name, setName] = useState(guestName);
  const [text, setText] = useState("");
  const code = readInviteCode(text);
  const nameIsFine = !askName || isGuestName(name);
  if (hosting) return <HostScreen format={format} />;

  const start = (go: () => void) => {
    if (askName) setGuestName(name);
    go();
  };
  return (
    <MatchScreenFrame>
      <ScrollView
        contentContainerStyle={styles.start}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <View style={styles.heading}>
          <Image
            source={require("../../../assets/club/duel.png")}
            style={{ height: 92, width: "100%", borderRadius: 18 }}
          />
          <Image
            source={require("../../../assets/club/vs.png")}
            style={{ width: 74, height: 74, alignSelf: "center", marginTop: -86, marginBottom: 15 }}
          />
          <Text style={styles.title} accessibilityRole="header">
            Play a friend
          </Text>
          <Text style={styles.format}>{FORMAT_TEXT[format].name}</Text>
          <Text style={styles.detail}>{FORMAT_TEXT[format].detail}</Text>
        </View>
        {askName && (
          <View style={styles.section}>
            <Text style={styles.label}>Your name</Text>
            <TextInput
              {...PLAIN_INPUT}
              style={styles.input}
              value={name}
              onChangeText={setName}
              maxLength={20}
              accessibilityLabel="Your name"
            />
            {!nameIsFine && (
              <Text style={styles.hint}>Use 1 to 20 letters, digits, _ or -, without spaces.</Text>
            )}
          </View>
        )}
        <View style={styles.section}>
          <Button
            label="Create an invite"
            kind="primary"
            disabled={!nameIsFine}
            onPress={() => start(() => setHosting(true))}
          />
        </View>
        <View style={styles.section}>
          <Text style={styles.label}>Got a code?</Text>
          <Text style={styles.detail}>You play what your friend chose.</Text>
          <TextInput
            {...PLAIN_INPUT}
            style={styles.input}
            value={text}
            onChangeText={setText}
            // A pasted message has several lines. The code is found in it.
            multiline
            placeholder="Paste your friend's message or code"
            placeholderTextColor={colors.textDim}
            accessibilityLabel="Invite code"
          />
          {text.trim() !== "" && code === null && (
            <Text style={styles.hint}>There is no invite code in this yet.</Text>
          )}
          <Button
            label="Join"
            disabled={code === null || !nameIsFine}
            onPress={() => start(() => code !== null && router.push(`/invite/${code}`))}
          />
        </View>
        <Button label="Back" kind="plain" onPress={() => goHome(router)} />
      </ScrollView>
    </MatchScreenFrame>
  );
}

/** Codes and names must arrive exactly as typed. */
const PLAIN_INPUT = {
  autoCapitalize: "none",
  autoCorrect: false,
  spellCheck: false,
  autoComplete: "off",
  keyboardAppearance: "dark",
} as const;

function HostScreen({ format }: { format: MatchFormat }) {
  const [api] = useState(() => createInviteApi());
  const state = useFriendSession(async (): Promise<FriendOpening> => {
    const { invite, connection } = await api.createInvite({ format });
    return { invite, connection };
  });
  return (
    <FriendMatch state={state} chosen={format} waitingText="Waiting for your friend to join…" />
  );
}

export function FriendJoinScreen({ code }: { code: string }) {
  const [api] = useState(() => createInviteApi());
  const state = useFriendSession(async (): Promise<FriendOpening> => {
    return { connection: await api.joinInvite(code), invite: null };
  });
  return <FriendMatch state={state} waitingText="Joining your friend's match…" />;
}

function FriendMatch({
  state,
  chosen = null,
  waitingText,
}: {
  state: ReturnType<typeof useFriendSession>;
  /** The host's choice. The friend sees it once the match is found. */
  chosen?: MatchFormat | null;
  waitingText: string;
}) {
  return (
    <MatchScreenFrame>
      {state.status === "opening" && <Waiting text="Setting up the match…" invite={null} />}
      {state.status === "failed" && <Problem message={state.message} />}
      {state.status === "ready" && (
        <ReadyFriendMatch {...state} chosen={chosen} waitingText={waitingText} />
      )}
    </MatchScreenFrame>
  );
}

function ReadyFriendMatch({
  session,
  invite,
  chosen,
  waitingText,
}: {
  session: MatchSession;
  invite: Invite | null;
  chosen: MatchFormat | null;
  waitingText: string;
}) {
  const phase = useMatchState(session, (state) => state.phase);
  const connection = useMatchState(session, (state) => state.connection);
  const serverError = useMatchState(session, (state) => state.serverError);
  if (phase === "playing" || phase === "ended") {
    return (
      <>
        <MatchView session={session} />
        {chosen !== null && <OtherFormatNotice session={session} chosen={chosen} />}
      </>
    );
  }
  if (connection === "closed") {
    const lost = "The connection to the game server was lost. Please try again.";
    return <Problem message={serverError === null ? lost : inviteReasonText(serverError)} />;
  }
  const text = connection === "reconnecting" ? "Connection lost. Reconnecting…" : waitingText;
  return <Waiting text={text} invite={invite} format={chosen} />;
}

function Waiting({
  text,
  invite,
  format = null,
}: {
  text: string;
  invite: Invite | null;
  format?: MatchFormat | null;
}) {
  const router = useRouter();
  const [shareFailed, setShareFailed] = useState(false);
  const share = async () => {
    if (invite === null) return;
    setShareFailed(false);
    try {
      await Share.share({ message: inviteMessage(invite.code) });
    } catch {
      setShareFailed(true);
    }
  };
  return (
    // Scrolls only if it does not fit, for example with very large text.
    <ScrollView contentContainerStyle={styles.center} alwaysBounceVertical={false}>
      {invite !== null && (
        <View style={styles.inviteCard}>
          <Image
            source={require("../../../assets/club/hearts.png")}
            style={{ width: 104, height: 139, marginTop: -12 }}
          />
          {format !== null && <Text style={styles.format}>{FORMAT_TEXT[format].name}</Text>}
          <Text style={styles.label}>Invite code</Text>
          <Text
            style={[styles.code, invite.code.length > 8 && styles.longCode]}
            selectable
            maxFontSizeMultiplier={maxScale.tight}
            accessibilityLabel={`Invite code ${invite.code}`}
          >
            {invite.code}
          </Text>
          <Text style={styles.note}>
            Send it to your friend. It works once, for 10 minutes. Keep this screen open.
          </Text>
          <Button label="Share invite" kind="primary" onPress={share} />
          {shareFailed && (
            <Text style={styles.hint}>Couldn't open sharing. Send the code instead.</Text>
          )}
        </View>
      )}
      <ActivityIndicator color={colors.textDim} />
      <Text style={styles.text}>{text}</Text>
      <Button label="Cancel" kind="plain" onPress={() => goHome(router)} />
    </ScrollView>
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
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 24 },
  inviteCard: {
    backgroundColor: "#123e39",
    borderWidth: 2,
    borderColor: "#bb8d50",
    borderRadius: radius.large,
    padding: 20,
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
    width: "100%",
    maxWidth: 360,
  },
  start: {
    flexGrow: 1,
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    padding: 24,
    gap: 18,
  },
  heading: { gap: 4 },
  title: { ...type.title, color: colors.text, fontSize: 32 },
  format: { ...type.heading, color: colors.text },
  detail: { ...type.body, color: colors.textDim },
  section: { gap: 10 },
  input: {
    minHeight: 48,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.medium,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 16,
  },
  /** The server's codes are 22 characters long. */
  longCode: { fontSize: 20, letterSpacing: 0.5 },
  note: { color: colors.textDim, fontSize: 14, textAlign: "center" },
  label: { ...type.small, color: colors.textDim },
  code: { color: colors.text, fontSize: 32, fontWeight: "500", letterSpacing: 4 },
  text: { color: colors.text, fontSize: 16, textAlign: "center" },
  hint: { color: colors.warning, fontSize: 13, textAlign: "center" },
});
