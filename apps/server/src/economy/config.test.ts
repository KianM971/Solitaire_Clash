import { MATCH_FORMATS, type MatchFormat } from "@solitaire-clash/shared";
import { afterEach, describe, expect, test, vi } from "vitest";
import { matchRewardId, parseEconomyConfig, type RewardInput } from "./config.ts";
import { FAKE_CONFIG } from "./test-helpers.ts";

/** The fake config with one part replaced. */
function configWith(part: object): unknown {
  return { ...FAKE_CONFIG, ...part };
}

function configWithQuest(reward: unknown): unknown {
  return configWith({ rewards: { ...FAKE_CONFIG.rewards, quest: { q: reward } } });
}

describe("parseEconomyConfig", () => {
  test("reads a valid config", () => {
    const config = parseEconomyConfig(FAKE_CONFIG);
    expect(config.rewards.quest.get("fakeQuest")).toEqual({
      changes: [{ currency: "coins", amount: 13 }],
      items: [{ itemId: "fakeFreeze", quantity: 2 }],
    });
    expect(config.friendInvite).toEqual({
      changes: [{ currency: "gems", amount: 100 }],
      items: [],
    });
    expect(config.products.get("fakeGemPack")?.price).toEqual({ currency: "gems", amount: 43 });
    expect(config.tables.get("fakeSmall")).toEqual({ entryFee: 47, houseCut: 9 });
  });

  test("gives the same result after a round trip through JSON", () => {
    expect(parseEconomyConfig(JSON.parse(JSON.stringify(FAKE_CONFIG)))).toEqual(
      parseEconomyConfig(FAKE_CONFIG),
    );
  });

  test.each([
    ["no config", undefined, "config must be|config.rewards is missing"],
    ["a list", [], "config must be an object"],
    ["null", null, "config must be an object"],
    ["a missing part", configWith({ tables: undefined }), "config.tables is missing"],
    ["an unknown part", configWith({ table: {} }), "config.table is not a known setting"],
    ["a missing reason", configWith({ rewards: {} }), "config.rewards.quest is missing"],
    [
      "an unknown reason",
      configWith({ rewards: { ...FAKE_CONFIG.rewards, birthday: {} } }),
      "rewards.birthday is not a known setting",
    ],
    [
      "a missing day of the login reward",
      configWith({ rewards: { ...FAKE_CONFIG.rewards, streak: { "login.day1": { coins: 1 } } } }),
      "rewards.streak.login.day2 is missing",
    ],
    ["an empty reward", configWithQuest({}), "quest.q gives nothing"],
    ["a missing reward", configWithQuest(undefined), "quest.q is missing"],
    ["a misspelled currency", configWithQuest({ coin: 5 }), "quest.q.coin is not a known setting"],
    ["a negative reward", configWithQuest({ coins: -5 }), "quest.q.coins must be a whole number"],
    ["a reward of 0", configWithQuest({ coins: 0 }), "quest.q.coins must be a whole number"],
    ["a fraction", configWithQuest({ coins: 1.5 }), "quest.q.coins must be a whole number"],
    ["a number as text", configWithQuest({ coins: "5" }), "quest.q.coins must be a whole number"],
    ["a huge number", configWithQuest({ coins: 2 ** 53 }), "quest.q.coins must be a whole number"],
    ["a bad quantity", configWithQuest({ items: { x: 0.5 } }), "quest.q.items.x must be a whole"],
    ["an empty item id", configWithQuest({ items: { "": 1 } }), "quest.q.items has an empty id"],
    [
      "a free product",
      configWith({ products: { p: { price: {}, items: { x: 1 } } } }),
      "products.p.price must have exactly one currency",
    ],
    [
      "a product with two prices",
      configWith({ products: { p: { price: { coins: 1, gems: 1 }, items: { x: 1 } } } }),
      "products.p.price must have exactly one currency",
    ],
    [
      "a product paid in xp",
      configWith({ products: { p: { price: { xp: 1 }, items: { x: 1 } } } }),
      "products.p.price.xp is not a known setting",
    ],
    [
      "an empty product",
      configWith({ products: { p: { price: { coins: 1 }, items: {} } } }),
      "products.p.items is empty",
    ],
    [
      "a season reward for sale",
      configWith({ products: { p: { price: { gems: 1 }, items: { fakeCardBack: 1 } } } }),
      "products.p sells the season reward fakeCardBack",
    ],
    [
      "a table without a house cut",
      configWith({ tables: { t: { entryFee: 5 } } }),
      "tables.t.houseCut is missing",
    ],
    [
      "a negative house cut",
      configWith({ tables: { t: { entryFee: 5, houseCut: -1 } } }),
      "tables.t.houseCut must be a whole number",
    ],
    [
      "a table where winning earns nothing",
      configWith({ tables: { t: { entryFee: 5, houseCut: 5 } } }),
      "tables.t.houseCut must be below the entry fee",
    ],
    [
      "a pot that is too large",
      configWith({ tables: { t: { entryFee: Number.MAX_SAFE_INTEGER, houseCut: 1 } } }),
      "tables.t.entryFee is too large",
    ],
  ])("refuses %s", (_, input, message) => {
    expect(() => parseEconomyConfig(input)).toThrow(new RegExp(message));
  });

  test("lists all problems at once", () => {
    const input = configWith({ friendInvite: { gems: -1 }, tables: { t: { entryFee: 0 } } });
    expect(() => parseEconomyConfig(input)).toThrow(
      /friendInvite\.gems.*houseCut is missing.*entryFee must be/s,
    );
  });
});

describe("rewards for friend matches", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const withReward = (id: string, reward: RewardInput) =>
    configWith({ rewards: { ...FAKE_CONFIG.rewards, matchPlayed: { [id]: reward } } });
  const ids = (Object.keys(MATCH_FORMATS) as MatchFormat[]).flatMap((format) =>
    (["win", "draw", "loss"] as const).map((outcome) => matchRewardId("friend", format, outcome)),
  );

  test.each(ids)("%s gives only XP unless coins are allowed", (id) => {
    for (const reward of [{ coins: 1 }, { gems: 1, xp: 5 }, { xp: 5, items: { fakeFreeze: 1 } }]) {
      const config = withReward(id, reward);
      expect(() => parseEconomyConfig(config)).toThrow(`${id} gives more than XP`);
      expect(() => parseEconomyConfig(config, { allowFriendMatchCoins: true })).not.toThrow();
    }
    expect(() => parseEconomyConfig(withReward(id, { xp: 5 }))).not.toThrow();
  });

  test("coins cannot be allowed in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => parseEconomyConfig(FAKE_CONFIG, { allowFriendMatchCoins: true })).toThrow(
      "in production",
    );
    expect(() => parseEconomyConfig(FAKE_CONFIG)).not.toThrow();
  });

  test("other matches may give coins", () => {
    const id = matchRewardId("casual", "single", "win");
    expect(() => parseEconomyConfig(withReward(id, { coins: 5 }))).not.toThrow();
  });
});
