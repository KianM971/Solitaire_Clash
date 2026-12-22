import type { DailyReward } from "@solitaire-clash/shared";
import { type EconomyConfig, LOGIN_REWARD_IDS, type Reward } from "./config.ts";

const DAY_MS = 24 * 60 * 60_000;

/** The daily login reward at the time `now`. Claiming does not exist yet, so it is never due. */
export function getDailyReward(config: EconomyConfig, now: number): DailyReward {
  return {
    day: 1,
    claimable: false,
    // Days change at 00:00 UTC (CLAUDE.md section 9), and server time counts from such a moment.
    nextClaimAt: (Math.floor(now / DAY_MS) + 1) * DAY_MS,
    // `parseEconomyConfig` makes sure that all of them exist.
    days: LOGIN_REWARD_IDS.map((id) => (config.rewards.streak.get(id) as Reward).changes),
  };
}
