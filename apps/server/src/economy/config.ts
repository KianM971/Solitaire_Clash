import type {
  BalanceChange,
  Currency,
  ItemChange,
  MatchFormat,
  MatchMode,
  RewardReason,
} from "@solitaire-clash/shared";

/**
 * The balancing values. This file says which values exist, never what they are: the real ones come
 * from the owner's "Solitaire economy model" sheet.
 */
export interface EconomyConfig {
  /** Rewards by reason, then by reward id, such as one id per quest or level. */
  readonly rewards: Readonly<Record<ConfiguredRewardReason, ReadonlyMap<string, Reward>>>;
  readonly friendInvite: Reward;
  /** What can be bought with coins or gems, by product id. */
  readonly products: ReadonlyMap<string, Product>;
  /** Arcade coin tables, by table id. */
  readonly tables: ReadonlyMap<string, CoinTable>;
}

/** The friend invite has one fixed reward instead of a list. */
export type ConfiguredRewardReason = Exclude<RewardReason, "friendInvite">;

export interface Reward {
  readonly changes: readonly BalanceChange[];
  readonly items: readonly ItemChange[];
}

export interface Product {
  readonly price: { readonly currency: "coins" | "gems"; readonly amount: number };
  readonly items: readonly ItemChange[];
}

export interface CoinTable {
  /** Coins each of the two players pays. */
  readonly entryFee: number;
  /** Coins the house keeps from the pot. A whole number, so nothing ever needs rounding. */
  readonly houseCut: number;
}

/** The config as plain data, as it would be written in a JSON file. */
export interface EconomyConfigInput {
  /** Every reason must be listed. Use {} for one that is not offered yet. */
  readonly rewards: Readonly<Record<ConfiguredRewardReason, Readonly<Record<string, RewardInput>>>>;
  readonly friendInvite: RewardInput;
  readonly products: Readonly<Record<string, ProductInput>>;
  readonly tables: Readonly<Record<string, CoinTable>>;
}

export interface RewardInput {
  readonly coins?: number;
  readonly gems?: number;
  readonly xp?: number;
  /** Quantity by item id. */
  readonly items?: Readonly<Record<string, number>>;
}

export interface ProductInput {
  readonly price: { readonly coins: number } | { readonly gems: number };
  /** Quantity by item id. */
  readonly items: Readonly<Record<string, number>>;
}

/** For `friendInvite`: the one value that is already decided (CLAUDE.md section 10). */
export const FRIEND_INVITE_REWARD: RewardInput = { gems: 100 };

/** The rewards for `streak` that make up the 7 days of the daily login reward. */
export const LOGIN_REWARD_IDS: readonly string[] = [1, 2, 3, 4, 5, 6, 7].map(
  (day) => `login.day${day}`,
);

/** The id of a `matchPlayed` reward, for example "friend.bestOf3.win". */
export function matchRewardId(
  mode: MatchMode,
  format: MatchFormat,
  outcome: "win" | "draw" | "loss",
): string {
  return `${mode}.${format}.${outcome}`;
}

const CURRENCIES: readonly Currency[] = ["coins", "gems", "xp"];

const REWARD_REASONS: readonly ConfiguredRewardReason[] = [
  "matchPlayed",
  "quest",
  "streak",
  "levelUp",
  "rankUp",
  "season",
  "battlePass",
  "chest",
];

export interface EconomyConfigOptions {
  /** DEVELOPMENT ONLY: friend matches may give more than XP. Refused in production. */
  readonly allowFriendMatchCoins?: boolean;
}

/** Checks the config at startup. Throws one error that lists every problem. */
export function parseEconomyConfig(
  input: unknown,
  { allowFriendMatchCoins = false }: EconomyConfigOptions = {},
): EconomyConfig {
  if (allowFriendMatchCoins && process.env.NODE_ENV === "production") {
    throw new Error("Friend matches must not give coins in production");
  }
  const problems: string[] = [];

  function entriesOf(value: unknown, path: string): [string, unknown][] {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return Object.entries(value);
    }
    // A missing value is reported by `fieldsOf` for the object around it.
    if (value !== undefined) problems.push(`${path} must be an object`);
    return [];
  }

  /** The values of an object with known field names. */
  function fieldsOf(
    value: unknown,
    path: string,
    required: readonly string[],
    optional: readonly string[] = [],
  ): Map<string, unknown> {
    const fields = new Map(entriesOf(value, path));
    for (const name of required) {
      if (fields.get(name) === undefined) problems.push(`${path}.${name} is missing`);
    }
    for (const name of fields.keys()) {
      if (!required.includes(name) && !optional.includes(name)) {
        problems.push(`${path}.${name} is not a known setting`);
      }
    }
    return fields;
  }

  /** The values of an object whose names are ids. */
  function byId<T>(
    value: unknown,
    path: string,
    parse: (value: unknown, path: string) => T,
  ): Map<string, T> {
    const result = new Map<string, T>();
    for (const [id, item] of entriesOf(value, path)) {
      if (id.trim() === "") problems.push(`${path} has an empty id`);
      if (item === undefined) problems.push(`${path}.${id} is missing`);
      result.set(id, parse(item, `${path}.${id}`));
    }
    return result;
  }

  function wholeNumber(value: unknown, path: string, minimum: number): number {
    if (Number.isSafeInteger(value) && (value as number) >= minimum) return value as number;
    if (value !== undefined) problems.push(`${path} must be a whole number of at least ${minimum}`);
    return minimum;
  }

  function parseItems(value: unknown, path: string): ItemChange[] {
    const quantities = byId(value, path, (quantity, at) => wholeNumber(quantity, at, 1));
    return [...quantities].map(([itemId, quantity]) => ({ itemId, quantity }));
  }

  function parseReward(value: unknown, path: string): Reward {
    const fields = fieldsOf(value, path, [], [...CURRENCIES, "items"]);
    const changes = CURRENCIES.filter((currency) => fields.get(currency) !== undefined).map(
      (currency) => ({
        currency,
        amount: wholeNumber(fields.get(currency), `${path}.${currency}`, 1),
      }),
    );
    const items = parseItems(fields.get("items"), `${path}.items`);
    if (changes.length + items.length === 0) problems.push(`${path} gives nothing`);
    return { changes, items };
  }

  function parseProduct(value: unknown, path: string): Product {
    const fields = fieldsOf(value, path, ["price", "items"]);
    const price = fieldsOf(fields.get("price"), `${path}.price`, [], ["coins", "gems"]);
    if (price.size !== 1) problems.push(`${path}.price must have exactly one currency`);
    const currency = price.has("gems") ? "gems" : "coins";
    const amount = wholeNumber(price.get(currency), `${path}.price.${currency}`, 1);
    const items = parseItems(fields.get("items"), `${path}.items`);
    if (items.length === 0) problems.push(`${path}.items is empty`);
    return { price: { currency, amount }, items };
  }

  function parseTable(value: unknown, path: string): CoinTable {
    const fields = fieldsOf(value, path, ["entryFee", "houseCut"]);
    const entryFee = wholeNumber(fields.get("entryFee"), `${path}.entryFee`, 1);
    const houseCut = wholeNumber(fields.get("houseCut"), `${path}.houseCut`, 0);
    if (!Number.isSafeInteger(2 * entryFee)) problems.push(`${path}.entryFee is too large`);
    // "The winner takes most of the pot" (CLAUDE.md section 10), so winning always earns coins.
    if (houseCut >= entryFee) problems.push(`${path}.houseCut must be below the entry fee`);
    return { entryFee, houseCut };
  }

  const root = fieldsOf(input, "config", ["rewards", "friendInvite", "products", "tables"]);
  const rewards = fieldsOf(root.get("rewards"), "config.rewards", REWARD_REASONS);
  const rewardsFor = (reason: ConfiguredRewardReason) =>
    byId(rewards.get(reason), `config.rewards.${reason}`, parseReward);

  const config: EconomyConfig = {
    rewards: {
      matchPlayed: rewardsFor("matchPlayed"),
      quest: rewardsFor("quest"),
      streak: rewardsFor("streak"),
      levelUp: rewardsFor("levelUp"),
      rankUp: rewardsFor("rankUp"),
      season: rewardsFor("season"),
      battlePass: rewardsFor("battlePass"),
      chest: rewardsFor("chest"),
    },
    friendInvite: parseReward(root.get("friendInvite"), "config.friendInvite"),
    products: byId(root.get("products"), "config.products", parseProduct),
    tables: byId(root.get("tables"), "config.tables", parseTable),
  };

  for (const id of LOGIN_REWARD_IDS) {
    if (!config.rewards.streak.has(id)) problems.push(`config.rewards.streak.${id} is missing`);
  }

  // Two friends could play each other all day to farm coins (CLAUDE.md section 10).
  for (const [id, { changes, items }] of config.rewards.matchPlayed) {
    const givesOnlyXp = items.length === 0 && changes.every(({ currency }) => currency === "xp");
    if (id.startsWith("friend.") && !givesOnlyXp && !allowFriendMatchCoins) {
      problems.push(`config.rewards.matchPlayed.${id} gives more than XP for a friend match`);
    }
  }

  // Season rewards can only be earned, never bought (CLAUDE.md section 8).
  const seasonItems = new Set(
    [...config.rewards.season.values()].flatMap(({ items }) => items.map(({ itemId }) => itemId)),
  );
  for (const [productId, { items }] of config.products) {
    for (const { itemId } of items) {
      if (seasonItems.has(itemId)) {
        problems.push(`config.products.${productId} sells the season reward ${itemId}`);
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`Invalid economy config:\n- ${problems.join("\n- ")}`);
  }
  return config;
}
