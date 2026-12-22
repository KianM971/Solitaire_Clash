import { StyleSheet, Text } from "react-native";
import { connectToGhostRace } from "../../net/connect";
import { colors } from "../../ui/theme";
import { MatchScreenFrame, MatchView } from "../match/MatchScreen";
import { type MatchSession, useMatchSession, useMatchState } from "../match/useMatch";
import { raceHint } from "./raceHint";

/** A new player's first match, against a ghost. It runs on the phone, without a server. */
export function FirstRaceScreen() {
  const session = useMatchSession(connectToGhostRace, "casual");
  return <MatchScreenFrame>{session !== null && <Race session={session} />}</MatchScreenFrame>;
}

function Race({ session }: { session: MatchSession }) {
  const found = useMatchState(session, (state) => state.info !== null);
  // There is nobody to search for, so not even a flash of "Finding a match…".
  return found ? <MatchView session={session} hint={<Hint session={session} />} /> : null;
}

/** In the bottom bar, which is always there, so a hint never resizes the board. */
function Hint({ session }: { session: MatchSession }) {
  const hint = useMatchState(session, raceHint);
  if (hint === null) return null;
  return (
    <Text style={styles.hint} accessibilityLiveRegion="polite">
      {hint}
    </Text>
  );
}

const styles = StyleSheet.create({
  hint: { flex: 1, alignSelf: "center", color: colors.text, fontSize: 15, lineHeight: 20 },
});
