/** What the online server pays and sells. */
import {
  type EconomyConfig,
  type EconomyConfigInput,
  FRIEND_INVITE_REWARD,
  type ProductInput,
  parseEconomyConfig,
} from "./config.ts";

/** PLACEHOLDER: what every cosmetic costs. Little enough to buy one after the first daily reward. */
const COSMETIC_PRICE = { coins: 20 };

/**
 * The card backs and tables of the SoliClash design (CLAUDE.md section 10). A list and not "all of
 * them", because the older ones still exist for whoever owns them, but are not sold any more.
 */
const ITEMS_FOR_SALE: readonly string[] = [
  "back.candy",
  "back.midnight",
  "back.sakura",
  "back.winter",
  "back.pirate",
  "table.velvet",
  "table.throne",
  "table.midnight",
  "table.lounge",
  "table.harbour",
];

/**
 * PLACEHOLDER: all numbers here except the friend invite. The real ones come from the owner's
 * "Solitaire economy model" sheet. Balances may be reset before the launch.
 */
export const ONLINE_ECONOMY: EconomyConfigInput = {
  rewards: {
    // Only XP, because two friends could farm coins (CLAUDE.md section 10).
    matchPlayed: {
      "friend.single.win": { xp: 20 },
      "friend.single.draw": { xp: 15 },
      "friend.single.loss": { xp: 10 },
      "friend.timeLimit.win": { xp: 8 },
      "friend.timeLimit.draw": { xp: 6 },
      "friend.timeLimit.loss": { xp: 4 },
      "friend.bestOf3.win": { xp: 50 },
      "friend.bestOf3.draw": { xp: 35 },
      "friend.bestOf3.loss": { xp: 25 },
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
  products: productsFor(ITEMS_FOR_SALE),
  tables: {},
};

export function loadOnlineEconomyConfig(): EconomyConfig {
  return parseEconomyConfig(ONLINE_ECONOMY);
}

/** One product for each of these cosmetics, with the same id. */
export function productsFor(itemIds: readonly string[]): Record<string, ProductInput> {
  return Object.fromEntries(
    itemIds.map((itemId) => [itemId, { price: COSMETIC_PRICE, items: { [itemId]: 1 } }]),
  );
}
