import { describe, expect, test } from "vitest";
import type { RewardRequest } from "./rewards.ts";
import { createTestEconomy, FAKE_CONFIG } from "./test-helpers.ts";

const win: RewardRequest = {
  playerId: "anna",
  reason: "matchPlayed",
  rewardId: "fakeWin",
  matchId: "m1",
};

const otherReasons = [
  ["quest", "fakeQuest"],
  ["streak", "fakeStreak"],
  ["levelUp", "fakeLevel"],
  ["rankUp", "fakeRank"],
  ["season", "fakeSeason"],
  ["battlePass", "fakeTier"],
  ["chest", "fakeChest"],
] as const;

describe("grantReward", () => {
  test("pays the configured match reward once per match", async () => {
    const { economy } = createTestEconomy();
    expect(await economy.grantReward(win)).toMatchObject({
      isNew: true,
      event: {
        type: "rewardGranted",
        reason: "matchPlayed",
        matchId: "m1",
        changes: [
          { currency: "coins", amount: 11 },
          { currency: "xp", amount: 7 },
        ],
        balances: { coins: 11, gems: 0, xp: 7 },
      },
    });
    expect((await economy.grantReward(win)).isNew).toBe(false);
    expect((await economy.grantReward({ ...win, matchId: "m2" })).isNew).toBe(true);
    expect((await economy.grantReward({ ...win, playerId: "ben" })).isNew).toBe(true);
    expect((await economy.getAccount("anna")).balances.coins).toBe(22);
  });

  test.each(otherReasons)("pays a %s reward once per source", async (reason, rewardId) => {
    const { economy } = createTestEconomy();
    const request = { playerId: "anna", reason, rewardId, sourceId: "s1", matchId: null };
    const first = await economy.grantReward(request);
    expect(first).toMatchObject({ isNew: true, event: { type: "rewardGranted", reason } });
    expect(await economy.grantReward(request)).toEqual({ ...first, isNew: false });
    expect((await economy.grantReward({ ...request, sourceId: "s2" })).isNew).toBe(true);
  });

  test("refuses a second, different reward for the same source", async () => {
    const { economy } = createTestEconomy();
    await economy.grantReward(win);
    const loss = economy.grantReward({ ...win, rewardId: "fakeLoss" });
    await expect(loss).rejects.toMatchObject({ code: "conflict" });
  });

  test("returns the original reward after the config has changed", async () => {
    const { economy, withConfig } = createTestEconomy();
    const first = await economy.grantReward(win);
    const matchPlayed = { fakeWin: { coins: 999 } };
    const changed = withConfig({
      ...FAKE_CONFIG,
      rewards: { ...FAKE_CONFIG.rewards, matchPlayed },
    });
    expect(await changed.grantReward(win)).toEqual({ ...first, isNew: false });
  });

  test.each(["unknown", "constructor", ""])("refuses the reward id %j", async (rewardId) => {
    const { economy } = createTestEconomy();
    await expect(economy.grantReward({ ...win, rewardId })).rejects.toMatchObject({
      code: "notFound",
    });
  });

  test("refuses an empty source", async () => {
    const { economy } = createTestEconomy();
    await expect(economy.grantReward({ ...win, matchId: "" })).rejects.toMatchObject({
      code: "invalid",
    });
  });
});
