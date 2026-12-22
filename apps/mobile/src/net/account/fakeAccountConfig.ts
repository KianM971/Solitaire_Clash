/** Placeholder numbers of the fake server. The real server has its own. */
export const FAKE_ACCOUNT = {
  latencyMs: 120,
  /** Enough to buy a few things, but not everything. */
  startCoins: 1200,
  /** Coins for every cosmetic that is not a default. */
  cosmeticPrice: 500,
  dailyRewards: [
    { coins: 25 },
    { coins: 35 },
    { coins: 50 },
    { coins: 65 },
    { coins: 80 },
    { coins: 100 },
    { coins: 150, gems: 5 },
  ],
} as const;
