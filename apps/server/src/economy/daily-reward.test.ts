import { describe, expect, test } from "vitest";
import { createMemoryStore, type EconomyStore, LOGIN_REWARD_IDS } from "./index.ts";
import { createBusyStore, createTestEconomy } from "./test-helpers.ts";

const DAY_MS = 24 * 60 * 60_000;
const MIDNIGHT = Date.UTC(2027, 0, 1);

/** A test economy where all days are counted from `MIDNIGHT`. */
function setUp(store?: EconomyStore) {
  const { economy, ledger, clock } = createTestEconomy(store);
  const claimAt = (now: number, playerId = "anna") => {
    clock.time = now;
    return economy.claimDailyReward(playerId, now);
  };
  const dailyAt = (now: number, playerId = "anna") => economy.getDailyReward(playerId, now);
  const entries = (playerId = "anna") => ledger.store.transaction((tx) => tx.listEntries(playerId));
  const rewardIds = async () => (await entries()).map(({ rewardId }) => rewardId);
  return { economy, ledger, clock, claimAt, dailyAt, entries, rewardIds };
}

test("the first claim pays day 1", async () => {
  const { claimAt, dailyAt, entries, ledger } = setUp();
  const daily = await dailyAt(MIDNIGHT);
  expect(daily).toMatchObject({ day: 1, claimable: true, nextClaimAt: MIDNIGHT + DAY_MS });
  expect(daily.days.map(([change]) => change?.amount)).toEqual([53, 54, 55, 56, 57, 58, 59]);

  expect(await claimAt(MIDNIGHT)).toMatchObject({
    status: "claimed",
    result: {
      isNew: true,
      event: { type: "rewardGranted", reason: "streak", matchId: null, balances: { coins: 53 } },
    },
  });
  expect(await dailyAt(MIDNIGHT)).toMatchObject({ day: 2, claimable: false });
  expect((await ledger.getAccount("anna")).balances.coins).toBe(53);
  const [entry] = await entries();
  expect(entry?.rewardId).toBe("login.day1");
  expect(entry?.idempotencyKey).toContain('"login:2027-01-01"');
});

test("a second claim on the same day changes nothing", async () => {
  const { claimAt, rewardIds } = setUp();
  await claimAt(MIDNIGHT);
  expect(await claimAt(MIDNIGHT + DAY_MS - 1)).toEqual({ status: "notClaimable" });
  expect(await rewardIds()).toEqual(["login.day1"]);
});

test("seven days in a row pay all seven rewards, then it starts again", async () => {
  const { claimAt, dailyAt, rewardIds } = setUp();
  for (let day = 0; day < 9; day++) {
    // At a different time each day: only the date counts.
    const now = MIDNIGHT + day * DAY_MS + ((day * 7) % 24) * 60 * 60_000;
    expect(await dailyAt(now)).toMatchObject({ day: (day % 7) + 1, claimable: true });
    expect(await claimAt(now)).toMatchObject({ status: "claimed" });
    expect(await dailyAt(now)).toMatchObject({ day: ((day + 1) % 7) + 1, claimable: false });
  }
  expect(await rewardIds()).toEqual([...LOGIN_REWARD_IDS, "login.day1", "login.day2"]);
});

test("a missed day starts again at day 1", async () => {
  const { claimAt, dailyAt, rewardIds } = setUp();
  await claimAt(MIDNIGHT);
  await claimAt(MIDNIGHT + DAY_MS);
  // The last moment to keep the streak, and the first moment after it.
  expect(await dailyAt(MIDNIGHT + 3 * DAY_MS - 1)).toMatchObject({ day: 3, claimable: true });
  expect(await dailyAt(MIDNIGHT + 3 * DAY_MS)).toMatchObject({ day: 1, claimable: true });
  await claimAt(MIDNIGHT + 3 * DAY_MS);
  expect(await rewardIds()).toEqual(["login.day1", "login.day2", "login.day1"]);
});

test("the day changes at 00:00 UTC", async () => {
  const { claimAt, dailyAt, rewardIds } = setUp();
  expect((await dailyAt(MIDNIGHT - 1)).nextClaimAt).toBe(MIDNIGHT);
  expect((await dailyAt(MIDNIGHT)).nextClaimAt).toBe(MIDNIGHT + DAY_MS);
  expect((await dailyAt(MIDNIGHT + 1)).nextClaimAt).toBe(MIDNIGHT + DAY_MS);
  await claimAt(MIDNIGHT - 1);
  expect(await dailyAt(MIDNIGHT - 1)).toMatchObject({ day: 2, claimable: false });
  expect(await dailyAt(MIDNIGHT)).toMatchObject({ day: 2, claimable: true });
  expect(await claimAt(MIDNIGHT + 1)).toMatchObject({ status: "claimed" });
  expect(await rewardIds()).toEqual(["login.day1", "login.day2"]);
});

test("a claim that is saved after midnight counts for the day it was made", async () => {
  const { economy, clock, dailyAt, claimAt, rewardIds } = setUp();
  // The ledger's own clock is already on the next day.
  clock.time = MIDNIGHT;
  const claim = await economy.claimDailyReward("anna", MIDNIGHT - 1);
  expect(claim).toMatchObject({ status: "claimed", result: { event: { createdAt: MIDNIGHT } } });
  expect(await dailyAt(MIDNIGHT - 1)).toMatchObject({ day: 2, claimable: false });
  expect(await dailyAt(MIDNIGHT)).toMatchObject({ day: 2, claimable: true });
  await claimAt(MIDNIGHT);
  expect(await rewardIds()).toEqual(["login.day1", "login.day2"]);
});

test("other streak rewards neither count as a login nor block one", async () => {
  const { economy, claimAt, dailyAt } = setUp();
  const today = "2027-01-02";
  for (const sourceId of ["2027-01-01", today, `play:${today}`]) {
    await economy.grantReward({
      playerId: "anna",
      reason: "streak",
      rewardId: "fakeStreak",
      sourceId,
      matchId: null,
    });
  }
  expect(await dailyAt(MIDNIGHT + DAY_MS)).toMatchObject({ day: 1, claimable: true });
  expect(await claimAt(MIDNIGHT + DAY_MS)).toMatchObject({ status: "claimed" });
});

test("each player has a streak of their own", async () => {
  const { claimAt, dailyAt } = setUp();
  await claimAt(MIDNIGHT, "anna");
  expect(await dailyAt(MIDNIGHT, "ben")).toMatchObject({ day: 1, claimable: true });
  expect(await claimAt(MIDNIGHT, "ben")).toMatchObject({ status: "claimed" });
});

describe("simultaneous claims", () => {
  test("pay once, also when the store repeats transactions", async () => {
    let transactions = 0;
    // Undoes every second transaction, so a claim is decided again after another one was saved.
    const { claimAt, rewardIds } = setUp(createBusyStore(() => ++transactions % 2 === 1));
    await claimAt(MIDNIGHT - 1);
    const claims = await Promise.all(Array.from({ length: 5 }, () => claimAt(MIDNIGHT)));
    expect(claims.map(({ status }) => status).sort()).toEqual([
      "claimed",
      ...Array(4).fill("notClaimable"),
    ]);
    expect(await rewardIds()).toEqual(["login.day1", "login.day2"]);
  });

  test("a claim that lost against another one is not claimable", async () => {
    const inner = createMemoryStore();
    const rival = setUp(inner);
    let runs = 0;
    const { claimAt, rewardIds } = setUp(createBusyStore(() => ++runs === 1, inner));
    const [lost, won] = await Promise.all([claimAt(MIDNIGHT), rival.claimAt(MIDNIGHT)]);
    // The first run saw no claim yet. It was undone, and the rival came before the second run.
    expect(runs).toBe(2);
    expect(won).toMatchObject({ status: "claimed" });
    expect(lost).toEqual({ status: "notClaimable" });
    expect(await rewardIds()).toEqual(["login.day1"]);
  });
});
