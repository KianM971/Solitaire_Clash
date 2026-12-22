/**
 * What the fake server pays after a match. PLACEHOLDERS: the same made-up numbers as the real
 * development server, coins included. In production friend matches pay XP only (CLAUDE.md §10).
 */
import type { BalanceChange, MatchFormat } from "@solitaire-clash/shared";

type Outcome = "win" | "draw" | "loss";

const REWARDS: Readonly<
  Record<MatchFormat, Readonly<Record<Outcome, { readonly coins: number; readonly xp: number }>>>
> = {
  single: { win: { coins: 50, xp: 20 }, draw: { coins: 25, xp: 15 }, loss: { coins: 10, xp: 10 } },
  timeLimit: { win: { coins: 20, xp: 8 }, draw: { coins: 10, xp: 6 }, loss: { coins: 5, xp: 4 } },
  bestOf3: {
    win: { coins: 120, xp: 50 },
    draw: { coins: 60, xp: 35 },
    loss: { coins: 30, xp: 25 },
  },
};

/** A loser with fewer moves gets nothing. Moves that were undone do not count. */
export const MIN_MOVES_FOR_LOSER = 10;

export function matchReward(
  format: MatchFormat,
  outcome: Outcome,
  keptMoves: number,
): readonly BalanceChange[] {
  if (outcome === "loss" && keptMoves < MIN_MOVES_FOR_LOSER) return [];
  const { coins, xp } = REWARDS[format][outcome];
  return [
    { currency: "coins", amount: coins },
    { currency: "xp", amount: xp },
  ];
}
