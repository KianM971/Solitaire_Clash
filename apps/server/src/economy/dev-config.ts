/** DEVELOPMENT ONLY. Refuses to load in production. */
import { COSMETICS } from "@solitaire-clash/shared";
import { type EconomyConfig, parseEconomyConfig } from "./config.ts";
import { ONLINE_ECONOMY, productsFor } from "./online-config.ts";

/**
 * DEVELOPMENT ONLY: the placeholder numbers of the online server, but friend matches give coins too,
 * so that there is something to spend. And every cosmetic is for sale, also the ones that are not
 * sold online any more: that is how a test player can get an old one and see that it still works.
 */
export function loadDevEconomyConfig(): EconomyConfig {
  if (process.env.NODE_ENV === "production") throw new Error("Development only");
  const config = {
    ...ONLINE_ECONOMY,
    rewards: {
      ...ONLINE_ECONOMY.rewards,
      matchPlayed: {
        "friend.single.win": { coins: 50, xp: 20 },
        "friend.single.draw": { coins: 25, xp: 15 },
        "friend.single.loss": { coins: 10, xp: 10 },
        "friend.timeLimit.win": { coins: 20, xp: 8 },
        "friend.timeLimit.draw": { coins: 10, xp: 6 },
        "friend.timeLimit.loss": { coins: 5, xp: 4 },
        "friend.bestOf3.win": { coins: 120, xp: 50 },
        "friend.bestOf3.draw": { coins: 60, xp: 35 },
        "friend.bestOf3.loss": { coins: 30, xp: 25 },
      },
    },
    products: productsFor(
      COSMETICS.filter(({ isDefault }) => !isDefault).map(({ itemId }) => itemId),
    ),
  };
  return parseEconomyConfig(config, { allowFriendMatchCoins: true });
}
