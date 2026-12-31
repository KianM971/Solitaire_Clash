/** DEVELOPMENT ONLY. Refuses to load in production. */
import { COSMETICS } from "@solitaire-clash/shared";
import {
  type EconomyConfig,
  type EconomyConfigInput,
  FRIEND_INVITE_REWARD,
  parseEconomyConfig,
} from "./config.ts";

/** What every cosmetic costs. Low enough to try the shop after the first daily reward. */
const COSMETIC_PRICE = { coins: 20 };

/**
 * DEVELOPMENT ONLY: placeholder numbers, so that the app has something to show. The real ones come
 * from the owner's "Solitaire economy model" sheet.
 */
export function loadDevEconomyConfig(): EconomyConfig {
  if (process.env.NODE_ENV === "production") throw new Error("Development only");
  const config: EconomyConfigInput = {
    rewards: {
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
      quest: {},
      streak: {
        "login.day1": { coins: 25 },
        "login.day2": { coins: 35 },
        "login.day3": { coins: 50 },
        "login.day4": { coins: 65 },
        "login.day5": { coins: 80 },
        "login.day6": { coins: 100 },
        "login.day7": { coins: 150, gems: 5 },
      },
      levelUp: {},
      rankUp: {},
      season: {},
      battlePass: {},
      chest: {},
    },
    friendInvite: FRIEND_INVITE_REWARD,
    products: Object.fromEntries(
      COSMETICS.filter(({ isDefault }) => !isDefault).map(({ itemId }) => [
        itemId,
        { price: COSMETIC_PRICE, items: { [itemId]: 1 } },
      ]),
    ),
    tables: {},
  };
  return parseEconomyConfig(config, { allowFriendMatchCoins: true });
}
