import { useLocalSearchParams } from "expo-router";
import { FriendStartScreen } from "../../features/match/FriendMatchScreens.tsx";
import { formatFromRoute } from "../../features/match/format.ts";

/** Starts a friend match: create an invite or enter a code. Home adds `?format=`. */
export default function InviteRoute() {
  const { format } = useLocalSearchParams();
  return <FriendStartScreen format={formatFromRoute(format)} />;
}
