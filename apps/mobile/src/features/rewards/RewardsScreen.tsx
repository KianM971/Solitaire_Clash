import type { DailyReward } from "@solitaire-clash/shared";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { account, useAccount } from "../../lib/accountHooks";
import { giveFeedback } from "../../lib/feedback";
import { Button } from "../../ui/Button";
import { RewardRow } from "../../ui/RewardRow";
import { Sheet } from "../../ui/Sheet";
import { colors, radius, space, type } from "../../ui/theme";
import { CoinBalance } from "../customise/CoinBalance";
import { useAnnouncement } from "../how-to-play/screenReader";
import { CheckMark } from "./CheckMark";
import { DayStrip } from "./DayStrip";
import { countdownText, secondsLeft, todayRow } from "./daily";
import { RewardsDevPanel } from "./RewardsDevPanel";

// No numbers: the server does not send what a match pays. Friend matches may pay XP only.
const MATCH_REWARDS =
  "A win pays the most, a draw less, and a loss the least. A loss never costs you coins, " +
  "but with only a few moves it pays nothing. Leaving a match and solo games pay nothing.";

/** The daily reward, and how matches pay. */
export function RewardsScreen() {
  const daily = useAccount((state) => state.account?.daily ?? null);
  const connection = useAccount((state) => state.connection);
  // With large text there is no room for it beside the title.
  const balanceBelow = useWindowDimensions().fontScale > 1.3;
  useEffect(() => {
    account.refresh();
    return () => account.dismissResults();
  }, []);

  return (
    <Sheet title="Rewards" headerRight={balanceBelow ? undefined : <CoinBalance />}>
      {balanceBelow && (
        <View style={styles.balance}>
          <CoinBalance />
        </View>
      )}
      <View style={styles.rows}>
        {daily === null ? (
          <RewardRow
            title="Daily reward"
            detail={
              connection === "offline"
                ? "You're offline. Connect to the internet to see your reward."
                : "Connecting…"
            }
          />
        ) : (
          <Daily daily={daily} />
        )}
        <RewardRow title="Match rewards" detail={MATCH_REWARDS} />
      </View>
      <RewardsDevPanel />
    </Sheet>
  );
}

export function Daily({ daily }: { daily: DailyReward }) {
  const { claimable, nextClaimAt } = daily;
  const connection = useAccount((state) => state.connection);
  const claiming = useAccount((state) => state.claiming);
  const left = useSecondsLeft(nextClaimAt);
  const { title, detail, status } = todayRow(daily, { connection, claiming }, left);
  useClaimFeedback();
  const news = status === "ready" && claiming === null ? "" : detail;
  useAnnouncement(news, news);

  return (
    <>
      <View style={styles.week}>
        <DayStrip daily={daily} />
        <Text style={styles.countdown} accessibilityLabel={countdownText(claimable, left, true)}>
          {countdownText(claimable, left)}
        </Text>
      </View>
      <RewardRow
        title={title}
        detail={detail}
        // Not after a failure: its text would be in green.
        ready={status === "ready" && claiming === null}
        right={
          status === "claimed" ? (
            <CheckMark size={28} />
          ) : status === "unavailable" ? undefined : (
            <Button
              label="Claim"
              kind="primary"
              disabled={status === "claiming"}
              onPress={account.claimDaily}
            />
          )
        }
      />
    </>
  );
}

/** By the server's clock, because the phone's can be wrong. */
function useSecondsLeft(until: number): number {
  const offset = useAccount((state) => state.clockOffsetMs);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return secondsLeft(until, now + offset);
}

function useClaimFeedback(): void {
  const event = useAccount((state) => state.lastEvent);
  const handled = useRef(event);
  useEffect(() => {
    if (event === handled.current) return;
    handled.current = event;
    if (event?.type === "rewardGranted" && event.reason === "streak") {
      giveFeedback({ haptic: "win", sounds: ["foundation"] });
    }
  }, [event]);
}

const styles = StyleSheet.create({
  balance: { alignItems: "center" },
  rows: { gap: space.gap },
  week: {
    gap: 14,
    padding: 12,
    borderRadius: radius.large,
    borderCurve: "continuous",
    borderWidth: 2,
    borderColor: colors.tileTop,
  },
  countdown: {
    ...type.body,
    color: colors.textDim,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
});
