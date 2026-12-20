import { describe, expect, test } from "vitest";
import { createBusyStore, createTestEconomy, FAKE_CONFIG } from "./test-helpers.ts";

const invite = { inviterId: "anna", invitedId: "ben" };

describe("rewardFriendInvite", () => {
  test("grants 100 gems to the inviter", async () => {
    const { economy } = createTestEconomy();
    expect(await economy.rewardFriendInvite(invite)).toMatchObject({
      status: "rewarded",
      result: {
        playerId: "anna",
        event: { type: "rewardGranted", reason: "friendInvite", balances: { gems: 100 } },
      },
    });
    expect((await economy.getAccount("ben")).balances.gems).toBe(0);
  });

  test("grants it only the first time, also for other friends and simultaneous calls", async () => {
    const { economy, withConfig } = createTestEconomy(createBusyStore(() => false));
    const invites = ["ben", "ben", "cleo", "dan"].map((invitedId) =>
      economy.rewardFriendInvite({ inviterId: "anna", invitedId }),
    );
    const statuses = (await Promise.all(invites)).map(({ status }) => status);
    expect(statuses.filter((status) => status === "rewarded")).toHaveLength(1);
    expect(statuses.filter((status) => status === "alreadyRewarded")).toHaveLength(3);

    const changed = withConfig({ ...FAKE_CONFIG, friendInvite: { gems: 1 } });
    expect(await changed.rewardFriendInvite(invite)).toEqual({ status: "alreadyRewarded" });
    expect((await economy.getAccount("anna")).balances.gems).toBe(100);
  });

  test("ignores self-invites, which do not use up the reward", async () => {
    const { economy } = createTestEconomy();
    expect(await economy.rewardFriendInvite({ inviterId: "anna", invitedId: "anna" })).toEqual({
      status: "selfInvite",
    });
    expect((await economy.getAccount("anna")).balances.gems).toBe(0);
    expect(await economy.rewardFriendInvite(invite)).toMatchObject({ status: "rewarded" });
  });

  test("lets an invited player be rewarded for an invite of their own", async () => {
    const { economy } = createTestEconomy();
    await economy.rewardFriendInvite(invite);
    const own = await economy.rewardFriendInvite({ inviterId: "ben", invitedId: "cleo" });
    expect(own).toMatchObject({ status: "rewarded", result: { playerId: "ben" } });
  });
});
