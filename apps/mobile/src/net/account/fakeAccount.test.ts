import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountConnection, AccountMessage } from "./accountConnection.ts";
import { FakeAccountServer } from "./fakeAccount.ts";

const DAY = 24 * 60 * 60_000;
const NOON = 20_000 * DAY + DAY / 2;

beforeEach(() => void vi.useFakeTimers({ now: NOON }));
afterEach(() => void vi.useRealTimers());

function join(server: FakeAccountServer, playerId = "Kim") {
  const messages: AccountMessage[] = [];
  const closed = vi.fn();
  const connection = server.open(playerId, {
    message: (message) => messages.push(message),
    closed,
  });
  vi.advanceTimersByTime(100);
  const ask = (...request: Parameters<AccountConnection["send"]>) => {
    messages.length = 0;
    connection.send(...request);
    vi.advanceTimersByTime(100);
    return messages.map((message) =>
      message.name === "accountError" ? message.payload.reason : message.name,
    );
  };
  const account = () => {
    ask("getAccount", {});
    const [message] = messages;
    if (message?.name !== "account") throw new Error("No account");
    return message.payload;
  };
  return { ask, account, closed, connection, messages };
}

const server = (startCoins = 1200) => new FakeAccountServer({ latencyMs: 100, startCoins });

describe("fake account server", () => {
  it("sends the account after joining, and keeps it for the next connection", () => {
    const fake = server();
    const first = join(fake);
    expect(first.messages.map(({ name }) => name)).toEqual(["account"]);
    expect(first.account().profile).toEqual({
      playerId: "Kim",
      displayName: "Kim",
      isGuest: true,
      canChangeName: false,
    });
    first.ask("buyProduct", { purchaseId: "p1", productId: "back.felt" });
    first.connection.close();
    expect(join(fake).account()).toMatchObject({
      balances: { coins: 700 },
      items: [{ itemId: "back.felt", count: 1 }],
    });
    expect(join(fake, "Alex").account()).toMatchObject({ balances: { coins: 1200 }, items: [] });
  });

  it("charges a repeated purchase once and refuses what cannot be bought", () => {
    const { ask, account } = join(server(600));
    const buy = (purchaseId: string, productId: string) =>
      ask("buyProduct", { purchaseId, productId });
    expect(buy("p1", "back.felt")).toEqual(["economyEvent", "account"]);
    expect(buy("p1", "back.felt")).toEqual(["economyEvent", "account"]);
    expect(buy("p2", "back.felt")).toEqual(["alreadyOwned"]);
    expect(buy("p3", "back.ivory")).toEqual(["insufficientFunds"]);
    expect(buy("p4", "back.brass")).toEqual(["notFound"]);
    expect(account().balances.coins).toBe(100);
  });

  it("equips only what the player has and what fits", () => {
    const { ask, account } = join(server());
    expect(ask("equip", { slot: "table", itemId: "table.felt" })).toEqual(["notOwned"]);
    expect(ask("equip", { slot: "table", itemId: "back.brass" })).toEqual(["notFound"]);
    ask("buyProduct", { purchaseId: "p1", productId: "table.felt" });
    expect(ask("equip", { slot: "table", itemId: "table.felt" })).toEqual(["account"]);
    expect(account().equipped.table).toBe("table.felt");
  });

  it("gives the daily reward once a day, for 7 days, and starts over after a missed one", () => {
    const { ask, account } = join(server(0));
    for (const day of [1, 2, 3, 4, 5, 6, 7]) {
      expect(account().daily).toMatchObject({ day, claimable: true });
      expect(ask("claimDaily", {})).toEqual(["economyEvent", "account"]);
      expect(ask("claimDaily", {})).toEqual(["notClaimable"]);
      vi.setSystemTime(NOON + day * DAY);
    }
    expect(account()).toMatchObject({
      balances: { coins: 505, gems: 5 },
      daily: { day: 1, claimable: true, nextClaimAt: 20_008 * DAY },
    });
    ask("claimDaily", {});
    vi.setSystemTime(NOON + 9 * DAY);
    expect(account().daily).toMatchObject({ day: 1, claimable: true });
  });

  it("can move its clock and the daily reward for development", () => {
    const fake = server(0);
    const { ask, account } = join(fake);
    fake.setDailyDay(7);
    expect(account().daily).toMatchObject({ day: 7, claimable: true });
    ask("claimDaily", {});
    expect(account()).toMatchObject({ balances: { gems: 5 }, daily: { day: 1, claimable: false } });

    fake.skipToNextDay(5000);
    const { serverTime, daily } = account();
    expect(daily.nextClaimAt - serverTime).toBeLessThanOrEqual(5000);
    expect(daily.claimable).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(account().daily).toMatchObject({ day: 1, claimable: true });

    fake.setDailyDay(3);
    fake.skipDays(1);
    vi.advanceTimersByTime(100);
    expect(account().daily).toMatchObject({ day: 1, claimable: true });
  });

  it("can lose an answer, fail and be offline", () => {
    const fake = server();
    const first = join(fake);
    fake.loseNextAnswer();
    expect(first.ask("claimDaily", {})).toEqual([]);
    expect(first.closed).toHaveBeenCalledTimes(1);

    const second = join(fake);
    expect(second.account().daily.claimable).toBe(false);
    fake.failNext();
    expect(second.ask("getAccount", {})).toEqual(["internal"]);
    fake.goOffline(1000);
    expect(second.closed).toHaveBeenCalledTimes(1);
    expect(join(fake).closed).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(join(fake).closed).not.toHaveBeenCalled();
  });

  it("keeps messages in order when the connection gets faster", () => {
    const fake = server();
    const { connection, messages } = join(fake);
    fake.setLatency(1000);
    connection.send("claimDaily", {});
    vi.advanceTimersByTime(600);
    fake.setLatency(10);
    connection.send("getAccount", {});
    vi.advanceTimersByTime(2000);
    const last = messages.at(-1);
    expect(last?.name === "account" && last.payload.balances.coins).toBe(1225);
    expect(messages.map(({ name }) => name)).toEqual([
      "account",
      "economyEvent",
      "account",
      "account",
    ]);
  });
});
