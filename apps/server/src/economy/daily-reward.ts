import type { DailyReward } from "@solitaire-clash/shared";
import { type EconomyConfig, LOGIN_REWARD_IDS, type Reward } from "./config.ts";
import type { Ledger, LedgerResult } from "./ledger.ts";
import { grantRewardIn, rewardKey } from "./rewards.ts";
import type { EconomyTransaction } from "./store.ts";

const DAY_MS = 24 * 60 * 60_000;

export type DailyClaimResult =
  | { readonly status: "claimed"; readonly result: LedgerResult }
  /** The reward of this day was already claimed. */
  | { readonly status: "notClaimable" };

/** The player's daily login reward at the time `now`. */
export async function getDailyReward(
  config: EconomyConfig,
  ledger: Ledger,
  playerId: string,
  now: number,
): Promise<DailyReward> {
  const due = await ledger.store.transaction((tx) => findDueDay(tx, playerId, now));
  return {
    ...due,
    // Days change at 00:00 UTC (CLAUDE.md section 9), and server time counts from such a moment.
    nextClaimAt: (Math.floor(now / DAY_MS) + 1) * DAY_MS,
    // `parseEconomyConfig` makes sure that all of them exist.
    days: LOGIN_REWARD_IDS.map((id) => (config.rewards.streak.get(id) as Reward).changes),
  };
}

/**
 * Claims the daily login reward for the day of `now`. That is the only clock used here, so a claim
 * at midnight cannot mix two days.
 */
export async function claimDailyReward(
  config: EconomyConfig,
  ledger: Ledger,
  playerId: string,
  now: number,
): Promise<DailyClaimResult> {
  // One transaction for deciding and granting. Of two claims at once, the second sees the first.
  return ledger.store.transaction<DailyClaimResult>(async (tx) => {
    const { day, claimable } = await findDueDay(tx, playerId, now);
    if (!claimable) return { status: "notClaimable" };
    const result = await grantRewardIn(config, ledger, tx, {
      playerId,
      reason: "streak",
      rewardId: LOGIN_REWARD_IDS[day - 1] as string,
      sourceId: loginSourceId(now),
      matchId: null,
    });
    return { status: "claimed", result };
  });
}

/** The day that can be claimed at the time `now`, or else the next one. */
async function findDueDay(
  tx: EconomyTransaction,
  playerId: string,
  now: number,
): Promise<Pick<DailyReward, "day" | "claimable">> {
  const today = await findClaimedDay(tx, playerId, now);
  if (today !== null) return { day: dayAfter(today), claimable: false };
  // Only yesterday matters: its entry knows how far the streak was, and without it the streak ended.
  const yesterday = await findClaimedDay(tx, playerId, now - DAY_MS);
  return { day: yesterday === null ? 1 : dayAfter(yesterday), claimable: true };
}

/**
 * Which of the 7 days the player claimed on the date of `time`. Looks for the date in the key,
 * because the `createdAt` of an entry can already be the next day.
 */
async function findClaimedDay(
  tx: EconomyTransaction,
  playerId: string,
  time: number,
): Promise<number | null> {
  const entry = await tx.findEntry(rewardKey("streak", playerId, loginSourceId(time)));
  return entry === null ? null : LOGIN_REWARD_IDS.indexOf(entry.rewardId ?? "") + 1;
}

function dayAfter(day: number): number {
  return (day % LOGIN_REWARD_IDS.length) + 1;
}

/** Names the UTC date. The prefix keeps it apart from other rewards with the reason `streak`. */
function loginSourceId(time: number): string {
  return `login:${new Date(time).toISOString().slice(0, 10)}`;
}
