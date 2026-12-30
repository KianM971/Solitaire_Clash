import {
  ACCOUNT_ROOM,
  type AccountSnapshot,
  type MatchFormat,
  type Move,
} from "@solitaire-clash/shared";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import {
  createEconomy,
  createLedger,
  createMemoryStore,
  type Economy,
  parseEconomyConfig,
  type RewardRequest,
} from "../economy/index.ts";
import { FAKE_CONFIG } from "../economy/test-helpers.ts";
import { createDevEconomy } from "./dev-services.ts";
import {
  createClient,
  SERIES_SEEDS,
  startMatch,
  startTestServer,
  type TestPlayer,
  winningMoves,
} from "./test-helpers.ts";

const FORMATS: readonly MatchFormat[] = ["single", "timeLimit", "bestOf3"];
const ROOMS = {
  shortGrace: { reconnectGraceMs: 200 },
  longBreak: { seriesBreakMs: 1_000 },
  timed: { timeLimitMs: 500 },
  impatient: { reconnectGraceMs: 100, rematchWindowMs: 100, saveWaitMs: 100 },
};

/** Every reward that a room asked for, also if it was refused. */
const requests: RewardRequest[] = [];

/** `before` can delay a reward or make it fail. */
function recording(economy: Economy, before?: (request: RewardRequest) => Promise<void>): Economy {
  return {
    ...economy,
    async grantReward(request) {
      requests.push(request);
      await before?.(request);
      return economy.grantReward(request);
    },
  };
}

const economy = recording(createDevEconomy());
let server: Awaited<ReturnType<typeof startTestServer>>;

beforeAll(async () => {
  // Expected problems would hide real ones in the output.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  server = await startTestServer(ROOMS, SERIES_SEEDS, economy);
});

afterAll(() => server.stop());

function start(format: MatchFormat, room?: string): Promise<[TestPlayer, TestPlayer]> {
  return startMatch(server.port, room, { format });
}

/** The rewards for the games this player was told about, such as { "guest-anna": "…win" }. */
function paid(player: TestPlayer): Record<string, string> {
  const matchIds = player.all("matchFound").map(({ matchId }) => matchId);
  const found = requests.filter(({ matchId }) => matchIds.includes(matchId ?? ""));
  expect(new Set(found.map(({ playerId }) => playerId)).size).toBe(found.length);
  // A series pays with the ID of its last game.
  for (const { matchId } of found) expect(matchId).toBe(matchIds.at(-1));
  return Object.fromEntries(found.map(({ playerId, rewardId }) => [playerId, rewardId]));
}

async function winningLine(player: TestPlayer): Promise<readonly Move[]> {
  const { matchId } = await player.wait("matchFound");
  const start = server.store.starts.find((record) => record.matchId === matchId);
  return winningMoves(SERIES_SEEDS[Number(start?.dealId.replace("dev-", ""))] as string);
}

const draws = (count: number): Move[] => Array(count).fill({ type: "draw" });
const changesOf = (coins: number, xp: number) => [
  { currency: "coins", amount: coins },
  { currency: "xp", amount: xp },
];

/** Everything that arrived after the last message of this type. */
function typesAfter(player: TestPlayer, type: string): string[] {
  const types = player.received.map((item) => item.type as string);
  return types.slice(types.lastIndexOf(type) + 1);
}

test.each(["single", "timeLimit"] as const)(
  "%s: winner and loser each get their own reward, after the result",
  async (format) => {
    const [anna, ben] = await start(format);
    await ben.playAll(draws(10));
    await anna.playAll(await winningLine(anna));
    const { matchId } = await anna.wait("matchEnd");
    const reward = { type: "rewardGranted", reason: "matchPlayed", matchId, items: [] };
    const [win, loss] = format === "single" ? [changesOf(50, 20), changesOf(10, 10)] : [];
    expect(await anna.wait("economyEvent")).toMatchObject({
      ...reward,
      changes: win ?? changesOf(20, 8),
    });
    expect(await ben.wait("economyEvent")).toMatchObject({
      ...reward,
      changes: loss ?? changesOf(5, 4),
    });
    await Promise.all([anna.sync(), ben.sync()]);
    for (const player of [anna, ben]) {
      expect(player.all("economyEvent")).toHaveLength(1);
      expect(typesAfter(player, "matchEnd")).toEqual([
        "rematchUpdate",
        "economyEvent",
        "clockSync",
      ]);
    }
  },
);

test("an open account room shows the new balances without asking", async () => {
  const [anna, ben] = await start("single");
  const accounts: AccountSnapshot[] = [];
  const account = await createClient(server.port, "ben").create(ACCOUNT_ROOM);
  const others: unknown[] = [];
  account.onMessage("account", (snapshot) => accounts.push(snapshot));
  account.onMessage("*", (type) => others.push(type));
  await vi.waitFor(() => expect(accounts).toHaveLength(1));
  anna.send("resign", {});
  const { balances } = await ben.wait("economyEvent");
  await vi.waitFor(() => expect(accounts).toHaveLength(2));
  expect(accounts[1]?.balances).toEqual(balances);
  expect(balances.coins - (accounts[0]?.balances.coins ?? 0)).toBe(50);
  expect(others).toEqual([]);
  await account.leave();
});

test("moves that were undone do not count for a loser", async () => {
  for (const undone of [2, 3]) {
    const [anna, ben] = await start("single");
    await ben.playAll(draws(12));
    for (let count = 0; count < undone; count++) await ben.undo();
    await anna.playAll(await winningLine(anna));
    await anna.wait("economyEvent");
    await ben.sync();
    expect(paid(anna)).toEqual({
      "guest-anna": "friend.single.win",
      ...(undone === 2 ? { "guest-ben": "friend.single.loss" } : {}),
    });
    expect(ben.all("economyEvent")).toHaveLength(undone === 2 ? 1 : 0);
  }
});

test.each(["single", "bestOf3"] as const)("%s: a draw pays both the same", async (format) => {
  const [anna, ben] = await start(format, "timed");
  await Promise.all([anna.playAll(draws(10)), ben.playAll(draws(10))]);
  const events = await Promise.all([anna.wait("economyEvent"), ben.wait("economyEvent")]);
  expect(events[0].changes).toEqual(events[1].changes);
  expect(events[0].id).not.toBe(events[1].id);
  const draw = `friend.${format}.draw`;
  expect(paid(anna)).toEqual({ "guest-anna": draw, "guest-ben": draw });
  expect(anna.all("matchEnd")).toHaveLength(format === "single" ? 1 : 3);
});

test("a draw without enough moves pays nothing", async () => {
  const [anna, ben] = await start("single", "timed");
  await ben.playAll(draws(10));
  await ben.wait("economyEvent");
  await anna.sync();
  expect(paid(ben)).toEqual({ "guest-ben": "friend.single.draw" });
  expect(anna.all("economyEvent")).toEqual([]);
});

test.each(["single", "timeLimit"] as const)(
  "%s: resigning is a forfeit, and doing it twice changes nothing",
  async (format) => {
    const [anna, ben] = await start(format);
    await anna.playAll(draws(15));
    anna.send("resign", {});
    anna.send("resign", {});
    await ben.wait("economyEvent");
    await Promise.all([anna.sync(), ben.sync()]);
    expect(paid(ben)).toEqual({ "guest-ben": `friend.${format}.win` });
    expect(anna.all("economyEvent")).toEqual([]);
    expect(ben.all("economyEvent")).toHaveLength(1);
  },
);

test.each(FORMATS)("%s: whoever leaves or does not come back gets nothing", async (format) => {
  for (const how of ["left", "lost"]) {
    const [anna, ben] = await start(format, "shortGrace");
    await anna.playAll(draws(15));
    if (how === "left") await anna.room.leave();
    else await anna.loseConnection();
    await ben.wait("economyEvent");
    expect(typesAfter(ben, "matchEnd")).toEqual(["rematchUpdate", "economyEvent"]);
    expect(paid(ben)).toEqual({ "guest-ben": `friend.${format}.win` });
  }
});

test("leaving after the result does not take the reward away", async () => {
  const [anna, ben] = await start("single");
  await ben.playAll(draws(10));
  await anna.playAll(await winningLine(anna));
  await ben.wait("matchEnd");
  await Promise.all([anna.room.leave(), ben.room.leave()]);
  expect(Object.keys(paid(anna))).toEqual(["guest-anna", "guest-ben"]);
});

test("a series pays once, and a loser may resign games and collect moves over all of them", async () => {
  for (const [moves, isPaid] of [
    [5, true],
    [4, false],
  ] as const) {
    const [anna, ben] = await start("bestOf3");
    await ben.playAll(draws(5));
    ben.send("resign", {});
    await ben.wait("matchFound", 2);
    expect(paid(anna)).toEqual({});
    await ben.playAll(draws(moves));
    // This decides the series, and is still not a forfeit of it.
    ben.send("resign", {});
    await anna.wait("economyEvent");
    await Promise.all([anna.sync(), ben.sync()]);
    expect(paid(anna)).toEqual({
      "guest-anna": "friend.bestOf3.win",
      ...(isPaid ? { "guest-ben": "friend.bestOf3.loss" } : {}),
    });
    expect(anna.all("economyEvent")).toHaveLength(1);
    expect(ben.all("economyEvent")).toHaveLength(isPaid ? 1 : 0);
  }
});

test("leaving between two games pays the other player, after seriesUpdate", async () => {
  const [anna, ben] = await start("bestOf3", "longBreak");
  await anna.playAll(draws(15));
  ben.send("resign", {});
  const { matchId } = await anna.wait("matchEnd");
  await anna.room.leave();
  expect(await ben.wait("economyEvent")).toMatchObject({ matchId, changes: changesOf(120, 50) });
  expect(typesAfter(ben, "seriesUpdate")).toEqual(["rematchUpdate", "economyEvent"]);
  expect(paid(ben)).toEqual({ "guest-ben": "friend.bestOf3.win" });
});

test("a player who is disconnected at the end is paid once, and hears about it after coming back", async () => {
  const [anna, ben] = await start("single");
  await ben.playAll(draws(10));
  const line = await winningLine(anna);
  await anna.playAll(line.slice(0, -1));
  await ben.loseConnection();
  await vi.waitFor(() => expect(anna.all("opponentProgress").at(-1)?.connected).toBe(false));
  const before = (await economy.getAccount("guest-ben")).balances.coins;
  await anna.playAll(line.slice(-1));
  const { matchId } = await anna.wait("matchEnd");
  await vi.waitFor(async () =>
    expect((await economy.getAccount("guest-ben")).balances.coins).toBe(before + 10),
  );
  const back = await ben.reconnect();
  back.send("reconnect", { matchId });
  expect((await back.wait("reconnect")).result?.winnerId).toBe("guest-anna");
  expect(await back.wait("economyEvent")).toMatchObject({ matchId, changes: changesOf(10, 10) });
  await back.sync();
  expect(back.all("economyEvent")).toHaveLength(1);
  expect((await economy.getAccount("guest-ben")).balances.coins).toBe(before + 10);
  expect(paid(anna)).toEqual({
    "guest-anna": "friend.single.win",
    "guest-ben": "friend.single.loss",
  });
});

/** Runs `work` with a server of its own. `errors` returns what was logged as an error so far. */
async function withEconomy(
  economy: Economy,
  work: (port: number, errors: () => string[], stop: () => Promise<void>) => Promise<void>,
): Promise<void> {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const own = await startTestServer(ROOMS, SERIES_SEEDS, economy);
  try {
    await work(own.port, () => logged.mock.calls.map(([text]) => String(text)), own.stop);
  } finally {
    await own.stop();
    logged.mockRestore();
  }
}

test("one reward that fails does not stop the other, or the end of the room", async () => {
  const broken = recording(createDevEconomy(), async ({ playerId }) => {
    if (playerId === "guest-anna") throw new Error("Out of order");
  });
  await withEconomy(broken, async (port, errors) => {
    const [anna, ben] = await startMatch(port, "timed", { format: "single" });
    await Promise.all([anna.playAll(draws(10)), ben.playAll(draws(10))]);
    expect((await ben.wait("economyEvent")).changes).toEqual(changesOf(25, 15));
    await anna.sync();
    expect(anna.all("matchEnd")).toHaveLength(1);
    expect(anna.all("economyEvent")).toEqual([]);
    const { matchId } = await anna.wait("matchEnd");
    expect(errors()).toEqual([expect.stringContaining(`player guest-anna for match ${matchId}`)]);
  });
});

test("rewards that hang delay neither the result nor the closing of the room", async () => {
  const hanging = recording(createDevEconomy(), () => new Promise(() => {}));
  await withEconomy(hanging, async (port, errors, stop) => {
    const [anna, ben] = await startMatch(port, "impatient", { format: "single" });
    ben.send("resign", {});
    await Promise.all([anna.wait("matchEnd"), ben.wait("matchEnd")]);
    await vi.waitFor(() => expect([anna.closeCodes, ben.closeCodes]).toEqual([[4000], [4000]]));
    await vi.waitFor(() =>
      expect(errors()).toEqual([expect.stringContaining("Stopped waiting for the rewards")]),
    );
    // A stop of the server does not hang either.
    const [carl] = await startMatch(port, "impatient", { format: "single" });
    carl.send("resign", {});
    await carl.wait("matchEnd");
    await stop();
    expect(errors()).toHaveLength(2);
  });
});

test("a stop of the server waits for rewards that were started, and pays no aborted match", async () => {
  const inner = createDevEconomy();
  const slow = recording(inner, () => new Promise((resolve) => setTimeout(resolve, 300)));
  await withEconomy(slow, async (port, errors, stop) => {
    const [running] = await startMatch(port, undefined, { format: "single" });
    await running.playAll(draws(15));
    const [between, opponent] = await startMatch(port, "longBreak", { format: "bestOf3" });
    await opponent.playAll(draws(15));
    between.send("resign", {});
    await between.wait("matchEnd");
    // Last, so that the reward is still on its way when the server stops.
    const [anna] = await startMatch(port, undefined, { format: "single" });
    anna.send("resign", {});
    await anna.wait("matchEnd");
    expect((await inner.getAccount("guest-ben")).balances.coins).toBe(0);
    await stop();
    expect((await inner.getAccount("guest-ben")).balances.coins).toBe(50);
    expect((await inner.getAccount("guest-anna")).balances.coins).toBe(0);
    expect(paid(running)).toEqual({});
    expect(paid(between)).toEqual({});
    expect(errors()).toEqual([]);
  });
});

test("with a config for production, a friend match pays only XP", async () => {
  const matchPlayed = { "friend.single.win": { xp: 20 } };
  const config = { ...FAKE_CONFIG, rewards: { ...FAKE_CONFIG.rewards, matchPlayed } };
  const ledger = createLedger({ store: createMemoryStore() });
  await withEconomy(createEconomy(parseEconomyConfig(config), ledger), async (port) => {
    const [anna, ben] = await startMatch(port);
    anna.send("resign", {});
    const event = await ben.wait("economyEvent");
    expect(event.changes).toEqual([{ currency: "xp", amount: 20 }]);
    expect(event.balances).toEqual({ coins: 0, gems: 0, xp: 20 });
  });
});
