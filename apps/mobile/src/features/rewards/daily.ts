/** What the Rewards screen and the ring on Home show about the daily reward. No React. */
import type { BalanceChange, DailyReward } from "@solitaire-clash/shared";
import type { AccountState } from "../../lib/account.ts";
import { type Price, priceText } from "../customise/items.ts";

const HOUR = 3600;

export interface Progress {
  /** Today's day of the cycle, from 1. */
  readonly today: number;
  /** How many days of this cycle are claimed, today included. */
  readonly claimed: number;
  readonly length: number;
}

/**
 * `day` is the next one to claim. Once day 7 is claimed that is day 1 again, but until the new day
 * starts the player still sees the finished cycle.
 */
export function progressOf({ day, claimable, days }: DailyReward): Progress {
  const length = days.length;
  if (claimable) return { today: day, claimed: day - 1, length };
  const today = day === 1 ? length : day - 1;
  return { today, claimed: today, length };
}

export function canClaim({ connection, account }: Pick<AccountState, "connection" | "account">) {
  return connection === "connected" && account?.daily.claimable === true;
}

interface Reward {
  readonly amounts: readonly Price[];
  /** There is also something that this version of the app does not know. */
  readonly more: boolean;
}

export function readReward(changes: readonly BalanceChange[] = []): Reward {
  const amounts = changes.flatMap(({ currency, amount }) =>
    currency === "coins" || currency === "gems" ? [{ currency, amount }] : [],
  );
  return { amounts, more: amounts.length < changes.length };
}

/** "150 coins and 5 gems" */
export function rewardText(changes: readonly BalanceChange[] | undefined): string {
  const { amounts, more } = readReward(changes);
  if (amounts.length === 0) return "A reward";
  return [...amounts.map(priceText), ...(more ? ["more"] : [])].join(" and ");
}

export interface StripDay extends Reward {
  readonly day: number;
  readonly claimed: boolean;
  readonly isToday: boolean;
  readonly isLast: boolean;
  /** All of it in words, for screen readers. */
  readonly label: string;
}

export function stripDays(daily: DailyReward): readonly StripDay[] {
  const { today, claimed, length } = progressOf(daily);
  return daily.days.map((changes, index) => {
    const day = index + 1;
    const isToday = day === today;
    const isClaimed = day <= claimed;
    const isLast = day === length;
    const label = [
      `Day ${day}${isToday ? ", today" : ""}${isLast ? ", the big one" : ""}`,
      rewardText(changes),
      isClaimed ? "Claimed" : isToday ? "Not claimed yet" : "Still to come",
    ].join(". ");
    return { ...readReward(changes), day, claimed: isClaimed, isToday, isLast, label };
  });
}

/**
 * The seconds left as they are shown: whole minutes from an hour up, so that the screen changes
 * only once a minute. Rounded up, so it is zero only when the time is over.
 */
export function secondsLeft(until: number, serverNow: number): number {
  const seconds = Math.max(0, Math.ceil((until - serverNow) / 1000));
  return seconds > HOUR ? Math.ceil(seconds / 60) * 60 : seconds;
}

/** "7 h 12 min", "12 min 5 s" or "5 s". Spoken: "7 hours 12 minutes". */
export function durationText(seconds: number, spoken = false): string {
  const units = [
    [Math.floor(seconds / HOUR), "h", "hour"],
    [Math.floor((seconds % HOUR) / 60), "min", "minute"],
    [seconds % 60, "s", "second"],
  ] as const;
  const first = units.findIndex(([count]) => count > 0);
  const shown = first === -1 ? units.slice(2) : units.slice(first, first + 2);
  return shown
    .map(([count, short, long]) => `${count} ${spoken ? long + (count === 1 ? "" : "s") : short}`)
    .join(" ");
}

export function countdownText(claimable: boolean, left: number, spoken = false): string {
  if (left === 0) return "A new day has started.";
  const time = durationText(left, spoken);
  return claimable ? `${time} left to claim` : `Next reward in ${time}`;
}

export interface TodayRow {
  readonly title: string;
  readonly detail: string;
  readonly status: "ready" | "claiming" | "claimed" | "unavailable";
}

/** Today's reward. `left` is what `secondsLeft` says. */
export function todayRow(
  daily: DailyReward,
  { connection, claiming }: Pick<AccountState, "connection" | "claiming">,
  left: number,
): TodayRow {
  const { today } = progressOf(daily);
  const title = rewardText(daily.days[today - 1]);
  const row = (status: TodayRow["status"], detail: string) => ({ title, status, detail });

  // What is known is about yesterday. The server may have started over at day 1.
  if (left === 0) {
    return connection === "connected"
      ? row("unavailable", "Getting today's reward…")
      : row("unavailable", "You're offline. Connect to the internet to see today's reward.");
  }
  if (!daily.claimable) {
    return row("claimed", `Claimed. Next: ${rewardText(daily.days[daily.day - 1])}.`);
  }
  if (connection !== "connected") {
    return claiming?.failure === "noAnswer"
      ? row("unavailable", "The connection was lost. We'll check if it worked once you're online.")
      : row("unavailable", "You're offline. Connect to the internet to claim this.");
  }
  if (claiming === null) return row("ready", `Day ${today}. Ready to claim`);
  switch (claiming.failure) {
    case null:
      return row("claiming", "Claiming…");
    case "notClaimable":
      // The store is asking for a fresh account, which says why.
      return row("unavailable", "Checking your reward…");
    case "noAnswer":
      return row("ready", "The connection was lost. Please claim it again.");
    default:
      return row("ready", "That didn't work. Please try again.");
  }
}
