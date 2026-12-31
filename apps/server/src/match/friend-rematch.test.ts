import { MATCH_RULES, type MatchFormat } from "@solitaire-clash/shared";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { Economy, RewardRequest } from "../economy/index.ts";
import { DEFAULT_MATCH_CONFIG, readMatchConfig } from "./config.ts";
import { createDevDeals, createDevEconomy } from "./dev-services.ts";
import type { DealSource } from "./services.ts";
import { SERIES_SEEDS, startMatch, startTestServer, TestPlayer } from "./test-helpers.ts";

const ROOMS = {
  shortGrace: { reconnectGraceMs: 300 },
  shortWindow: { rematchWindowMs: 1_000, reconnectGraceMs: 300 },
  waitsLonger: { rematchWindowMs: 600, reconnectGraceMs: 3_000 },
  countdown: { startDelayMs: 3_000 },
  longBreak: { seriesBreakMs: 5_000, reconnectGraceMs: 300 },
  shortDealWait: { dealWaitMs: 100, reconnectGraceMs: 300 },
};
const DRAW = { type: "draw" } as const;

let server: Awaited<ReturnType<typeof startTestServer>>;

beforeAll(async () => {
  // Expected problems would hide real ones in the output.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  server = await startTestServer(ROOMS, SERIES_SEEDS);
});

afterAll(() => server.stop());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Anna loses a match, so both have the result and can ask for a rematch. */
async function finishedMatch(room?: string, format: MatchFormat = "single", port = server.port) {
  const [anna, ben] = await startMatch(port, room, { format });
  await ben.play(DRAW);
  for (let game = 1; game <= (format === "bestOf3" ? 2 : 1); game++) {
    await Promise.all([anna.wait("matchFound", game), ben.wait("matchFound", game)]);
    anna.send("resign", {});
    await Promise.all([anna.wait("matchEnd", game), ben.wait("matchEnd", game)]);
  }
  const { matchId } = await anna.wait("rematchUpdate");
  await ben.wait("rematchUpdate");
  return { anna, ben, matchId };
}

const ask = (player: TestPlayer, matchId: string) =>
  player.send("rematch", { matchId, wanted: true });
const decline = (player: TestPlayer, matchId: string) =>
  player.send("rematch", { matchId, wanted: false });

/** Waits until this player knows that there is no rematch any more. */
function waitClosed(player: TestPlayer) {
  return vi.waitFor(
    () => {
      const last = player.all("rematchUpdate").at(-1);
      if (!last?.closed) throw new Error("The rematch is still open");
      return last;
    },
    { timeout: 3_000, interval: 2 },
  );
}

const closedByServer = (...players: TestPlayer[]) =>
  vi.waitFor(() => expect(players.map((p) => p.closeCodes)).toEqual(players.map(() => [4000])), {
    timeout: 3_000,
  });

const typesOf = (player: TestPlayer) => player.received.map(({ type }) => type);

test.each<MatchFormat>(["single", "timeLimit", "bestOf3"])(
  "%s: once both want it, a new match in the same format starts at 0:0 with a new deal",
  async (format) => {
    const { anna, ben, matchId } = await finishedMatch(undefined, format);
    const first = await anna.wait("matchFound");
    const end = await anna.wait("matchEnd");
    const games = format === "bestOf3" ? 2 : 1;
    const open = await anna.wait("rematchUpdate");
    expect(matchId).toBe(end.matchId);
    expect(open).toEqual({ matchId, wantedBy: [], expiresAt: open.expiresAt, closed: null });
    expect(Math.abs(open.expiresAt - end.endedAt - 60_000)).toBeLessThan(200);
    const types = typesOf(anna);
    expect(types[types.indexOf("rematchUpdate") - 1]).toBe("matchEnd");

    await sleep(20); // Asking later does not give more time.
    ask(ben, matchId);
    const asked = await anna.wait("rematchUpdate", 2);
    expect(asked).toEqual({ ...open, wantedBy: ["guest-ben"] });
    expect(await ben.wait("rematchUpdate", 2)).toEqual(asked);
    ask(anna, matchId);
    const second = await anna.wait("matchFound", games + 1);
    await ben.wait("matchFound", games + 1);
    expect(anna.all("rematchUpdate").slice(2)).toEqual([
      { ...open, wantedBy: ["guest-ben", "guest-anna"] },
    ]);

    expect(second).toMatchObject({
      mode: "friend",
      format,
      rules: first.rules,
      you: first.you,
      opponents: first.opponents,
      undoCount: 0,
      result: null,
      progress: [{ connected: true, graceEndsAt: null }],
    });
    expect(second.state.moveCount).toBe(0);
    if (format === "bestOf3") {
      expect(second.series).toMatchObject({
        gameNumber: 1,
        wins: [{ wins: 0 }, { wins: 0 }],
        nextGameAt: null,
        result: null,
      });
      expect(second.series?.seriesId).not.toBe(first.series?.seriesId);
    } else expect(second.series).toBeNull();
    const ids = anna.all("matchFound").map((found) => found.matchId);
    expect(new Set(ids).size).toBe(games + 1);
    const starts = server.store.starts.filter((start) => ids.includes(start.matchId));
    expect(new Set(starts.map(({ dealId }) => dealId)).size).toBe(games + 1);
    for (const { playerIds } of starts) expect(playerIds).toEqual(["guest-anna", "guest-ben"]);
    // The new match is a real one.
    await ben.play(DRAW);
    await anna.play(DRAW);
  },
);

test("players have 60 seconds for a rematch, unless the environment says otherwise", () => {
  expect(DEFAULT_MATCH_CONFIG.rematchWindowMs).toBe(60_000);
  expect(readMatchConfig({ REMATCH_WINDOW_SECONDS: "5" }).rematchWindowMs).toBe(5_000);
  expect(() => readMatchConfig({ REMATCH_WINDOW_SECONDS: "0" })).toThrow("REMATCH_WINDOW");
});

test("the new match has the usual countdown", async () => {
  const { anna, ben, matchId } = await finishedMatchWithoutMoves("countdown");
  ask(anna, matchId);
  ask(ben, matchId);
  const { startsAt } = await anna.wait("matchFound", 2);
  expect(startsAt - Date.now()).toBeGreaterThan(2_500);
  expect(startsAt - Date.now()).toBeLessThanOrEqual(3_000);
});

async function finishedMatchWithoutMoves(room?: string) {
  const [anna, ben] = await startMatch(server.port, room);
  anna.send("resign", {});
  const { matchId } = await anna.wait("rematchUpdate");
  await ben.wait("rematchUpdate");
  return { anna, ben, matchId };
}

test("both asking at the same moment, and more than once, starts exactly one match", async () => {
  const { anna, ben, matchId } = await finishedMatch();
  for (let count = 0; count < 3; count++) {
    ask(anna, matchId);
    ask(ben, matchId);
  }
  await Promise.all([anna.wait("matchFound", 2), ben.wait("matchFound", 2)]);
  await Promise.all([anna.sync(), ben.sync()]);
  await sleep(50);
  for (const player of [anna, ben]) {
    expect(player.all("matchFound")).toHaveLength(2);
    expect(player.all("rematchUpdate")).toHaveLength(3);
  }
  expect((await anna.wait("matchFound")).matchId).toBe((await ben.wait("matchFound")).matchId);
});

test("declining and giving up waiting are final, also from a player who never asked", async () => {
  for (const [asks, declines] of [
    ["ben", "anna"],
    ["anna", "anna"],
    [null, "ben"],
  ] as const) {
    const { anna, ben, matchId } = await finishedMatch("shortGrace");
    const players = { anna, ben };
    if (asks !== null) ask(players[asks], matchId);
    await players[declines].wait("rematchUpdate", asks === null ? 1 : 2);
    decline(players[declines], matchId);
    const wantedBy = asks === null ? [] : [`guest-${asks}`];
    const closed = await waitClosed(anna);
    expect(closed).toMatchObject({ matchId, wantedBy, closed: "declined" });
    expect(await waitClosed(ben)).toEqual(closed);
    const count = anna.all("rematchUpdate").length;

    // Whatever comes later changes nothing.
    for (const player of [anna, ben]) {
      ask(player, matchId);
      decline(player, matchId);
      await player.sync();
    }
    ben.send("reconnect", { matchId });
    expect((await ben.wait("reconnect")).result).toEqual(await ben.wait("matchEnd"));
    expect(await ben.wait("rematchUpdate", count + 1)).toEqual(closed);
    expect(anna.all("rematchUpdate")).toHaveLength(count);
    await closedByServer(anna, ben);
    expect(anna.all("matchFound")).toHaveLength(1);
  }
});

test("leaving after the result closes the rematch and changes nothing about the result", async () => {
  for (const asked of [true, false]) {
    const { anna, ben, matchId } = await finishedMatch("shortGrace");
    const end = await anna.wait("matchEnd");
    if (asked) ask(anna, matchId);
    await anna.wait("rematchUpdate", asked ? 2 : 1);
    await ben.room.leave(); // The winner, so a forfeit would change the result.
    expect((await waitClosed(anna)).closed).toBe("left");
    anna.send("reconnect", { matchId });
    expect((await anna.wait("reconnect")).result).toEqual(end);
    expect(anna.all("matchEnd")).toHaveLength(1);
    const ends = server.store.ends.filter((record) => record.matchId === matchId);
    expect(ends).toMatchObject([{ winnerId: "guest-ben" }]);
    await closedByServer(anna);
  }
});

test("whoever ends the match by leaving or not coming back cannot have a rematch", async () => {
  for (const how of ["left", "lost"]) {
    const [anna, ben] = await startMatch(server.port, "shortGrace");
    if (how === "left") await anna.room.leave();
    else await anna.loseConnection();
    const { matchId } = await ben.wait("matchEnd");
    await ben.sync();
    expect(ben.all("rematchUpdate")).toMatchObject([{ matchId, wantedBy: [], closed: "left" }]);
    ask(ben, matchId);
    await closedByServer(ben);
    expect(ben.all("rematchUpdate")).toHaveLength(1);
  }
});

test("a series that ends between two games by leaving has no rematch either", async () => {
  const [anna, ben] = await startMatch(server.port, "longBreak", { format: "bestOf3" });
  ben.send("resign", {});
  const { matchId } = await ben.wait("matchEnd");
  await ben.sync();
  expect(ben.all("rematchUpdate")).toEqual([]);
  await anna.room.leave();
  await waitClosed(ben);
  expect(ben.all("rematchUpdate")).toMatchObject([{ matchId, closed: "left" }]);
  const types = typesOf(ben);
  expect(types[types.indexOf("rematchUpdate") - 1]).toBe("seriesUpdate");
  await closedByServer(ben);
});

test("without an answer in time it expires, however late someone asked", async () => {
  const { anna, ben, matchId } = await finishedMatch("shortWindow");
  const { expiresAt } = await anna.wait("rematchUpdate");
  await sleep(600);
  ask(anna, matchId);
  const closed = await waitClosed(ben);
  expect(Math.abs(Date.now() - expiresAt)).toBeLessThan(500);
  expect(closed).toEqual({ matchId, wantedBy: ["guest-anna"], expiresAt, closed: "expired" });
  ask(ben, matchId);
  await ben.sync();
  expect(ben.all("matchFound")).toHaveLength(1);
  await closedByServer(anna, ben);
});

test("after a rated match there is no rematch, and the room closes as before", async () => {
  // Friend matches are not rated, but they are the only matches there are so far.
  const rules = vi.spyOn(MATCH_RULES.friend, "rated", "get");
  rules.mockReturnValue(true);
  try {
    const [anna, ben] = await startMatch(server.port, "shortGrace");
    anna.send("resign", {});
    const { matchId } = await anna.wait("matchEnd");
    ask(anna, matchId);
    ask(ben, matchId);
    ben.send("reconnect", { matchId });
    await ben.wait("reconnect");
    await closedByServer(anna, ben);
    for (const player of [anna, ben]) {
      expect(player.all("rematchUpdate")).toEqual([]);
      expect(player.all("matchFound")).toHaveLength(1);
    }
  } finally {
    rules.mockRestore();
  }
});

test("wrong IDs, malformed messages and anything while a game runs are ignored", async () => {
  const [anna, ben] = await startMatch(server.port);
  const [other] = await startMatch(server.port);
  const first = await anna.wait("matchFound");
  ask(anna, first.matchId);
  ask(ben, first.matchId);
  await Promise.all([anna.sync(), ben.sync()]);
  expect(typesOf(anna)).not.toContain("rematchUpdate");

  anna.send("resign", {});
  const { matchId } = await anna.wait("rematchUpdate");
  const strangers = (await other.wait("matchFound")).matchId;
  const wrongIds = [strangers, "", null, 1, undefined, {}];
  const garbage = [
    ...[undefined, null, 1, "x", true, [], {}, { matchId }],
    ...wrongIds.flatMap((id) => [true, false].map((wanted) => ({ matchId: id, wanted }))),
    ...["true", 1, 0, null, {}].map((wanted) => ({ matchId, wanted })),
  ];
  for (const player of [anna, ben]) {
    for (const payload of garbage) player.room.send("rematch", payload);
    await player.sync();
    expect(player.all("rematchUpdate")).toHaveLength(1);
  }

  ask(anna, matchId);
  ask(ben, matchId);
  const second = await ben.wait("matchFound", 2);
  // Too late for the first match, and too early for the second.
  for (const player of [anna, ben]) {
    decline(player, matchId);
    ask(player, matchId);
    decline(player, second.matchId);
    player.send("resign", { matchId });
    player.send("move", { seq: 0, move: DRAW, matchId });
    await player.sync();
    expect(player.all("rematchUpdate")).toHaveLength(3);
    expect(player.all("matchEnd")).toHaveLength(1);
    expect(player.all("moveRejected")).toEqual([]);
  }
  await ben.play(DRAW);
  expect((await other.wait("matchFound")).result).toBeNull();
});

test("moves, undos and resigning after the result change nothing", async () => {
  const { anna, ben, matchId } = await finishedMatch();
  const end = await ben.wait("matchEnd");
  for (const player of [anna, ben]) {
    const seq = player.view?.moveCount ?? 0;
    player.send("move", { seq, move: DRAW });
    player.send("undo", { seq });
    player.send("resign", {});
    player.send("resign", { matchId });
    await player.sync();
    expect(player.all("moveRejected").map(({ reason }) => reason)).toEqual(
      Array(2).fill("matchNotRunning"),
    );
    expect(player.all("matchEnd")).toEqual([end]);
    expect(player.all("rematchUpdate")).toHaveLength(1);
  }
  ask(anna, matchId);
  ask(ben, matchId);
  await anna.wait("matchFound", 2);
});

test("coming back before the new match shows the result and then the rematch", async () => {
  const { anna, ben, matchId } = await finishedMatch();
  const end = await ben.wait("matchEnd");
  await ben.loseConnection();
  await vi.waitFor(() => expect(anna.all("opponentProgress").at(-1)?.connected).toBe(false));
  ask(anna, matchId); // Works although Ben is away.
  await anna.wait("rematchUpdate", 2);
  const back = await ben.reconnect();
  back.send("reconnect", { matchId });
  const update = await back.wait("rematchUpdate");
  await back.wait("economyEvent");
  expect(typesOf(back)).toEqual(["reconnect", "rematchUpdate", "economyEvent"]);
  expect(await back.wait("reconnect")).toMatchObject({ matchId, result: end });
  expect(update).toMatchObject({ wantedBy: ["guest-anna"], closed: null });
  expect(update).toEqual(await anna.wait("rematchUpdate"));

  // Anna has made no move, so she gets `matchFound` again without asking.
  await anna.loseConnection();
  const annaBack = await anna.reconnect();
  await annaBack.sync();
  // Without a reward, because she resigned.
  expect(typesOf(annaBack)).toEqual(["matchFound", "rematchUpdate", "clockSync"]);
  expect(await annaBack.wait("matchFound")).toMatchObject({ matchId, result: end });
  ask(back, matchId);
  await Promise.all([annaBack.wait("matchFound", 2), back.wait("matchFound")]);
});

test("a player who was away for the result can still accept, or see that it is too late", async () => {
  for (const declined of [false, true]) {
    const [anna, ben] = await startMatch(server.port);
    await ben.play(DRAW);
    const { matchId } = await anna.wait("matchFound");
    await ben.loseConnection();
    await vi.waitFor(() => expect(anna.all("opponentProgress").at(-1)?.connected).toBe(false));
    anna.send("resign", {});
    await anna.wait("rematchUpdate");
    if (declined) decline(anna, matchId);
    else ask(anna, matchId);
    await anna.wait("rematchUpdate", 2);

    const back = await ben.reconnect();
    back.send("reconnect", { matchId });
    const { closed } = await back.wait("rematchUpdate");
    expect((await back.wait("reconnect")).result?.winnerId).toBe("guest-ben");
    expect(closed).toBe(declined ? "declined" : null);
    if (declined) continue;
    ask(back, matchId);
    await Promise.all([anna.wait("matchFound", 2), back.wait("matchFound")]);
  }
});

test("after the new match started, the ID of any earlier match gives the current one", async () => {
  const { anna, ben, matchId } = await finishedMatch(undefined, "bestOf3");
  const oldIds = anna.all("matchFound").map((found) => found.matchId);
  expect(oldIds).toHaveLength(2);
  ask(anna, matchId);
  ask(ben, matchId);
  const current = await ben.wait("matchFound", 3);
  await ben.play(DRAW);
  await ben.loseConnection();
  const back = await ben.reconnect();
  for (const [index, id] of oldIds.entries()) {
    back.send("reconnect", { matchId: id });
    const snapshot = await back.wait("reconnect", index + 1);
    expect(snapshot).toMatchObject({ matchId: current.matchId, result: null });
    expect(snapshot.state).toEqual(ben.view);
  }
  back.send("reconnect", { matchId: "unknown" });
  await back.sync();
  expect(back.all("reconnect")).toHaveLength(oldIds.length);
  expect(back.all("rematchUpdate")).toEqual([]);
});

test("if both asked and one is disconnected, the match waits for them past the deadline", async () => {
  const { anna, ben, matchId } = await finishedMatch("waitsLonger");
  const { expiresAt } = await ben.wait("rematchUpdate");
  ask(ben, matchId);
  await anna.wait("rematchUpdate", 2);
  await ben.loseConnection();
  await vi.waitFor(() => expect(anna.all("opponentProgress").at(-1)?.connected).toBe(false));
  // This is what Anna sees while she waits.
  expect((await anna.wait("opponentProgress")).graceEndsAt).toBeGreaterThan(expiresAt);
  ask(anna, matchId);
  expect(await anna.wait("rematchUpdate", 3)).toMatchObject({
    wantedBy: ["guest-ben", "guest-anna"],
    closed: null,
  });
  await sleep(expiresAt - Date.now() + 200);
  await anna.sync();
  expect(anna.all("rematchUpdate")).toHaveLength(3);
  expect(anna.all("matchFound")).toHaveLength(1);
  expect(anna.closeCodes).toEqual([]);

  const back = await ben.reconnect();
  const found = await anna.wait("matchFound", 2);
  await vi.waitFor(() => expect(back.all("matchFound").at(-1)?.matchId).toBe(found.matchId));
  expect(found.progress).toMatchObject([{ connected: true, graceEndsAt: null }]);
  await back.play(DRAW);
});

test("if both asked and one does not come back, the other is told and nobody waits on", async () => {
  const { anna, ben, matchId } = await finishedMatch("shortGrace");
  ask(ben, matchId);
  await anna.wait("rematchUpdate", 2);
  await ben.loseConnection();
  await vi.waitFor(() => expect(anna.all("opponentProgress").at(-1)?.connected).toBe(false));
  ask(anna, matchId);
  expect(await waitClosed(anna)).toMatchObject({
    wantedBy: ["guest-ben", "guest-anna"],
    closed: "left",
  });
  await closedByServer(anna);
  expect(anna.all("matchFound")).toHaveLength(1);
  expect(anna.all("matchEnd")).toHaveLength(1);
});

test("a player can give up waiting for a disconnected one", async () => {
  const { anna, ben, matchId } = await finishedMatch();
  ask(ben, matchId);
  await anna.wait("rematchUpdate", 2);
  await ben.loseConnection();
  await vi.waitFor(() => expect(anna.all("opponentProgress").at(-1)?.connected).toBe(false));
  ask(anna, matchId);
  decline(anna, matchId);
  expect((await waitClosed(anna)).closed).toBe("declined");
  const back = await ben.reconnect();
  back.send("reconnect", { matchId });
  expect((await waitClosed(back)).closed).toBe("declined");
  expect(back.all("matchFound")).toEqual([]);
});

/** Runs `work` with a server of its own. */
async function withDeals(deals: DealSource, work: (port: number) => Promise<void>) {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const own = await startTestServer(ROOMS, SERIES_SEEDS, createDevEconomy(), deals);
  try {
    await work(own.port);
    expect(logged.mock.calls.map(([text]) => String(text))).toEqual([
      expect.stringContaining("No deal available"),
    ]);
  } finally {
    await own.stop();
    logged.mockRestore();
  }
}

test("without another deal the rematch ends, and the result before it stays", async () => {
  const dealsOnce = createDevDeals(SERIES_SEEDS.slice(0, 1));
  let taken = 0;
  const hanging: DealSource = {
    take: (used) => (taken++ === 0 ? dealsOnce.take(used) : new Promise(() => {})),
  };
  for (const deals of [createDevDeals(SERIES_SEEDS.slice(0, 1)), hanging]) {
    await withDeals(deals, async (port) => {
      const { anna, ben, matchId } = await finishedMatch("shortDealWait", "single", port);
      ask(anna, matchId);
      ask(ben, matchId);
      for (const player of [anna, ben]) {
        const closed = await waitClosed(player);
        expect(closed.closed).toBe("expired");
        expect([...closed.wantedBy].sort()).toEqual(["guest-anna", "guest-ben"]);
      }
      ben.send("reconnect", { matchId });
      expect((await ben.wait("reconnect")).result).toMatchObject({
        winnerId: "guest-ben",
        reason: "forfeit",
      });
      expect(ben.all("error")).toEqual([]);
      await closedByServer(anna, ben);
    });
  }
});

/** Gives `instant` deals at once. The others wait until the test releases them. */
function slowDeals(instant: number) {
  const inner = createDevDeals(SERIES_SEEDS);
  let taken = 0;
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const deals: DealSource = {
    async take(used) {
      if (++taken > instant) await released;
      return inner.take(used);
    },
  };
  return { deals, release: () => release(), taken: () => taken };
}

test.each([
  ["declines", "declined"],
  ["leaves", "left"],
  ["does not come back", "left"],
  ["comes back at once", null],
  ["comes back after the deal is there", null],
] as const)("while the new deal is on its way, a player %s", async (what, closed) => {
  const { deals, release, taken } = slowDeals(1);
  const own = await startTestServer(ROOMS, SERIES_SEEDS, createDevEconomy(), deals);
  try {
    const room = what === "does not come back" ? "shortGrace" : undefined;
    const { anna, ben, matchId } = await finishedMatch(room, "single", own.port);
    ask(anna, matchId);
    ask(ben, matchId);
    await vi.waitFor(() => expect(taken()).toBe(2));
    const benIsAway = () =>
      vi.waitFor(() => expect(anna.all("opponentProgress").at(-1)?.connected).toBe(false));

    let back = ben;
    if (what === "declines") decline(ben, matchId);
    else if (what === "leaves") await ben.room.leave();
    else await ben.loseConnection();
    if (what === "comes back at once") {
      back = await ben.reconnect();
      await back.sync();
    } else if (closed === null) await benIsAway();
    if (closed !== null) expect((await waitClosed(anna)).closed).toBe(closed);

    release();
    await sleep(50);
    await anna.sync();
    if (what === "comes back after the deal is there") {
      expect(anna.all("matchFound")).toHaveLength(1);
      back = await ben.reconnect();
    }
    if (closed === null) {
      const { matchId: next } = await anna.wait("matchFound", 2);
      await vi.waitFor(() => expect(back.all("matchFound").at(-1)?.matchId).toBe(next));
      await back.play(DRAW);
    }
    const matches = closed === null ? 2 : 1;
    expect(anna.all("matchFound")).toHaveLength(matches);
    expect(own.store.starts).toHaveLength(matches);
    expect(taken()).toBe(2);
  } finally {
    release();
    await own.stop();
  }
});

test.each([1, 2])("a deal that never comes ends a Best of 3 before game %i", async (game) => {
  const { deals, release } = slowDeals(game - 1);
  await withDeals(deals, async (port) => {
    const anna = await TestPlayer.create(port, "anna", "shortDealWait", { format: "bestOf3" });
    const ben = await TestPlayer.join(port, "ben", anna.room.roomId);
    if (game === 2) {
      await Promise.all([anna.wait("matchFound"), ben.wait("matchFound")]);
      anna.send("resign", {});
    }
    for (const player of [anna, ben]) {
      expect(await player.wait("error")).toEqual({ reason: "internal", fatal: true });
      await vi.waitFor(() => expect(player.closeCodes).toHaveLength(1));
      expect(player.all("matchFound")).toHaveLength(game - 1);
      expect(player.all("rematchUpdate")).toEqual([]);
      expect(player.all("economyEvent")).toEqual([]);
    }
  });
  release();
});

test("a stop of the server closes the rematch, and an aborted match has none", async () => {
  const stopping = await startTestServer(ROOMS, SERIES_SEEDS);
  const [running] = await startMatch(stopping.port);
  const { anna, matchId } = await finishedMatch(undefined, "single", stopping.port);
  ask(anna, matchId);
  await anna.wait("rematchUpdate", 2);
  await stopping.stop();
  expect((await waitClosed(anna)).closed).toBe("expired");
  expect(anna.all("matchEnd")).toHaveLength(1);
  expect((await running.wait("matchEnd")).reason).toBe("aborted");
  await vi.waitFor(() => expect(running.closeCodes).toHaveLength(1));
  expect(running.all("rematchUpdate")).toEqual([]);
});

test("three matches in a row pay one reward each, and leaving forfeits only the last", async () => {
  const requests: RewardRequest[] = [];
  const inner = createDevEconomy();
  const economy: Economy = {
    ...inner,
    async grantReward(request) {
      requests.push(request);
      return inner.grantReward(request);
    },
  };
  const own = await startTestServer(ROOMS, SERIES_SEEDS, economy);
  try {
    const [anna, ben] = await startMatch(own.port, "shortGrace");
    for (const round of [1, 2, 3]) {
      const { matchId } = await ben.wait("matchFound", round);
      await anna.wait("matchFound", round);
      await ben.play(DRAW);
      if (round === 3) {
        await anna.room.leave();
        break;
      }
      anna.send("resign", {});
      expect((await ben.wait("economyEvent", round)).type).toBe("rewardGranted");
      await anna.wait("matchEnd", round);
      ask(anna, matchId);
      ask(ben, matchId);
    }
    await ben.wait("economyEvent", 3);
    expect((await waitClosed(ben)).closed).toBe("left");
    await closedByServer(ben);

    const ids = ben.all("matchFound").map(({ matchId }) => matchId);
    expect(new Set(ids).size).toBe(3);
    expect(requests.map(({ playerId, matchId }) => [playerId, matchId])).toEqual(
      ids.map((id) => ["guest-ben", id]),
    );
    expect(ben.all("matchEnd").map(({ matchId }) => matchId)).toEqual(ids);
    expect(own.store.starts.map(({ matchId }) => matchId)).toEqual(ids);
    expect(new Set(own.store.starts.map(({ dealId }) => dealId)).size).toBe(3);
    expect(own.store.ends).toMatchObject(
      ids.map((matchId) => ({ matchId, winnerId: "guest-ben", reason: "forfeit" })),
    );
    expect((await inner.getAccount("guest-ben")).balances.coins).toBe(150);
  } finally {
    await own.stop();
  }
});

test("a slow reward of an earlier match still arrives, and the closing room waits for it", async () => {
  const inner = createDevEconomy();
  const release: (() => void)[] = [];
  const economy: Economy = {
    ...inner,
    async grantReward(request) {
      // The first two rewards are slow, the others are not.
      if (release.length < 2) await new Promise<void>((resolve) => release.push(resolve));
      return inner.grantReward(request);
    },
  };
  const own = await startTestServer(ROOMS, SERIES_SEEDS, economy);
  try {
    const { anna, ben, matchId } = await finishedMatch(undefined, "single", own.port);
    ask(anna, matchId);
    ask(ben, matchId);
    const second = await ben.wait("matchFound", 2);
    await anna.wait("matchFound", 2);
    release[0]?.();
    expect(await ben.wait("economyEvent")).toMatchObject({ matchId });
    expect(anna.all("economyEvent")).toEqual([]);

    // Now the reward of the second match is slow, and the third match has been paid already.
    anna.send("resign", {});
    await Promise.all([anna.wait("matchEnd", 2), ben.wait("matchEnd", 2)]);
    ask(anna, second.matchId);
    ask(ben, second.matchId);
    await Promise.all([anna.wait("matchFound", 3), ben.wait("matchFound", 3)]);
    anna.send("resign", {});
    const third = await ben.wait("economyEvent", 2);
    expect(third).toMatchObject({ matchId: (await ben.wait("matchFound")).matchId });
    let stopped = false;
    const stopping = own.stop().then(() => {
      stopped = true;
    });
    await sleep(200);
    expect(stopped).toBe(false);
    release[1]?.();
    await stopping;
    expect((await inner.getAccount("guest-ben")).balances.coins).toBe(150);
  } finally {
    for (const resolve of release) resolve();
    await own.stop();
  }
});
