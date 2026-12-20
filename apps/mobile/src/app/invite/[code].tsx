import { useLocalSearchParams } from "expo-router";
import { FriendJoinScreen } from "../../features/match/FriendMatchScreens.tsx";

/**
 * Opens a friend's invite. Expo Router routes `solitaireclash://invite/<code>` here (and Expo Go's
 * `exp://<host>/--/invite/<code>`). The link format is an open decision: see net/invite/inviteLink.ts.
 */
export default function InviteCodeRoute() {
  const { code } = useLocalSearchParams<{ code: string }>();
  // Keyed by code, so opening another invite link while here starts over.
  return <FriendJoinScreen key={code} code={code ?? ""} />;
}
