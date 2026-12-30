import { type GameState, MATCH_FORMATS, MATCH_RULES, toBoardShape } from "@solitaire-clash/shared";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { readMatchConfig } from "./config.ts";
import {
  createClient,
  startMatch,
  startTestServer,
  TestPlayer,
  WINNING_MOVES,
  winningStates,
} from "./test-helpers.ts";

let server: Awaited<ReturnType<typeof startTestServer>>;

beforeAll(async () => {
  // Expected problems, such as refused logins, would hide real ones in the output.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  server = await startTestServer({
    shortGrace: { reconnectGraceMs: 200 },
    longGrace: { reconnectGraceMs: 60_000 },
    shortInvite: { inviteLifetimeMs: 200 },
    slowStart: { startDelayMs: 400 },
    timed: { timeLimitMs: 2_500 },
    fromEnv: { timeLimitMs: readMatchConfig({ MATCH_TIME_LIMIT_SECONDS: "300" }).timeLimitMs },
    noLimit: { timeLimitMs: null },
    slowProgress: { progressIntervalMs: 60_000 },
    normalRate: { maxMessagesPerSecond: 100, reconnectGraceMs: 200 },
  });
});

afterAll(() => server.stop());

const firstMove = WINNING_MOVES[0] as (typeof WINNING_MOVES)[number];

/** What was stored about the match this player is in. */
async function history(player: TestPlayer) {
  const { matchId } = await player.wait("matchFound");
  const ofMatch = (record: { readonly matchId: string }) => record.matchId === matchId;
  const { starts, moves, ends } = server.store;
  return {
    starts: starts.filter(ofMatch),
    moves: moves.filter(ofMatch),
    ends: ends.filter(ofMatch),
  };
}

test("a whole match: both play, the first to clear the deal wins", async () => {
  const before = Date.now();
  const [anna, ben] = await startMatch(server.port);
  const found = await anna.wait("matchFound");
  expect(found).toMatchObject({
    mode: "friend",
    you: { playerId: "guest-anna", rating: null, isGhost: false },
    opponents: [{ playerId: "guest-ben" }],
  });
  // Friend matches last at most 10 minutes (CLAUDE.md §16).
  expect(found.endsAt).toBe(found.startsAt + 600_000);
  expect(ben.view).toEqual(anna.view);

  await Promise.all([anna.playAll(WINNING_MOVES), ben.playAll(WINNING_MOVES.slice(0, 60))]);

  const end = await anna.wait("matchEnd");
  expect(end).toEqual({
    matchId: found.matchId,
    winnerId: "guest-anna",
    reason: "cleared",
    forfeit: null,
    endedAt: expect.any(Number),
    series: null,
    standings: [
      expect.objectContaining({ playerId: "guest-anna", foundationCount: 52 }),
      expect.objectContaining({ playerId: "guest-ben", moveCount: 60 }),
    ],
    rating: null,
  });
  expect(await ben.wait("matchEnd")).toEqual(end);
  expect(anna.all("moveRejected")).toEqual([]);
  // Every move is answered. The opponent hears about them in batches, up to the last card.
  expect(anna.all("moveAccepted").map(({ seq }) => seq)).toEqual(WINNING_MOVES.map((_, i) => i));
  expect(ben.all("opponentProgress").length).toBeLessThan(WINNING_MOVES.length);
  expect(ben.all("opponentProgress").at(-1)?.board.foundationCount).toBe(52);

  const { starts, moves, ends } = await history(anna);
  expect(starts).toMatchObject([{ playerIds: ["guest-anna", "guest-ben"], mode: "friend" }]);
  const annasMoves = moves.filter(({ playerId }) => playerId === "guest-anna");
  expect(annasMoves.map(({ move }) => move)).toEqual(WINNING_MOVES);
  expect(annasMoves.map(({ seq }) => seq)).toEqual(WINNING_MOVES.map((_, seq) => seq));
  const times = annasMoves.map(({ playedAt }) => playedAt);
  expect(times).toEqual([...times].sort((a, b) => a - b));
  expect(times[0]).toBeGreaterThanOrEqual(before);
  expect(times.at(-1)).toBeLessThanOrEqual(Date.now());
  expect(ends).toMatchObject([{ winnerId: "guest-anna", reason: "cleared" }]);

  ben.send("move", { seq: 60, move: firstMove });
  expect(await ben.wait("moveRejected")).toMatchObject({ seq: 60, reason: "matchNotRunning" });
});

test("after a rejected move, the moves already on their way do nothing", async () => {
  const [anna] = await startMatch(server.port);
  await anna.play(firstMove);
  const { view } = anna;

  anna.send("move", { seq: 1, move: { type: "wasteToFoundation" } });
  anna.send("move", { seq: 2, move: { type: "draw" } });
  anna.send("move", { seq: 3, move: { type: "draw" } });
  await anna.sync();
  expect(anna.all("moveRejected")).toEqual([
    { seq: 1, reason: "noCard", state: view, undoCount: 1, penaltyMs: 0 },
  ]);
  expect(anna.all("moveAccepted").filter(({ seq }) => seq > 0)).toEqual([]);

  // The same move sent twice counts once.
  anna.send("move", { seq: 1, move: { type: "draw" } });
  anna.send("move", { seq: 1, move: { type: "draw" } });
  await anna.sync();
  expect(anna.all("moveAccepted").filter(({ seq }) => seq > 0)).toHaveLength(1);
  expect(anna.all("moveRejected")).toHaveLength(1);
  expect((await history(anna)).moves).toHaveLength(2);
});

test("a player reconnects in mid-game and plays on to win", async () => {
  const [anna, ben] = await startMatch(server.port);
  await anna.playAll(WINNING_MOVES.slice(0, 40));
  const { matchId } = await anna.wait("matchFound");
  const { view } = anna;

  await anna.loseConnection();
  await vi.waitFor(() => expect(ben.all("opponentProgress").at(-1)?.connected).toBe(false));
  const { graceEndsAt } = await ben.wait("opponentProgress");
  expect(Math.abs((graceEndsAt ?? 0) - Date.now() - 5_000)).toBeLessThan(1_000);
  await ben.playAll(WINNING_MOVES.slice(0, 10));

  // Ben's last moves have been published, so Anna's snapshot shows them.
  await new Promise((resolve) => setTimeout(resolve, 50));

  const back = await anna.reconnect();
  await vi.waitFor(() => expect(ben.all("opponentProgress").at(-1)?.connected).toBe(true));
  back.send("reconnect", { matchId: "another match" });
  back.send("reconnect", { matchId });
  const snapshot = await back.wait("reconnect");
  expect(back.received).toHaveLength(1);
  expect(snapshot.state).toEqual(view);
  const transform = (await history(anna)).starts[0]?.transform;
  if (transform === undefined) throw new Error("The match was not stored");
  const board = toBoardShape(winningStates(transform)[10] as GameState);
  expect(snapshot.progress).toEqual([
    { playerId: "guest-ben", connected: true, graceEndsAt: null, clearedAt: null, board },
  ]);

  await back.playAll(WINNING_MOVES.slice(40));
  expect(await ben.wait("matchEnd")).toMatchObject({ winnerId: "guest-anna", reason: "cleared" });
});

test("a player who reconnects before their first move gets matchFound again", async () => {
  const [anna] = await startMatch(server.port);
  await anna.loseConnection();
  const back = await anna.reconnect();
  expect(await back.wait("matchFound")).toEqual(await anna.wait("matchFound"));
});

test("a reconnection token works only once", async () => {
  const [anna] = await startMatch(server.port);
  await anna.loseConnection();
  await anna.reconnect();
  await expect(anna.reconnect()).rejects.toThrow();
});

test("quitting loses the match at once", async () => {
  const [anna, ben] = await startMatch(server.port);
  await anna.playAll(WINNING_MOVES.slice(0, 5));
  await anna.room.leave();
  expect(await ben.wait("matchEnd")).toMatchObject({
    winnerId: "guest-ben",
    reason: "forfeit",
    forfeit: { playerId: "guest-anna", kind: "quit" },
  });
  await expect(TestPlayer.join(server.port, "carl", ben.room.roomId)).rejects.toThrow();
});

test("not coming back within the grace period loses the match", async () => {
  const [anna, ben] = await startMatch(server.port, "shortGrace");
  const lostAt = Date.now();
  await anna.loseConnection();
  expect(await ben.wait("matchEnd")).toMatchObject({
    winnerId: "guest-ben",
    reason: "forfeit",
    forfeit: { playerId: "guest-anna", kind: "disconnect" },
  });
  expect(Date.now() - lostAt).toBeGreaterThanOrEqual(180);
  await expect(anna.reconnect()).rejects.toThrow();
  // The room closes by itself afterwards.
  await vi.waitFor(() => expect(ben.closeCodes).toEqual([4000]));
});

test("a player who was away when the match ended still gets the result", async () => {
  // A whole game can take a busy computer longer than the usual time to come back.
  const [anna, ben] = await startMatch(server.port, "longGrace");
  const { matchId } = await anna.wait("matchFound");
  await ben.play(firstMove);
  await ben.loseConnection();
  await anna.playAll(WINNING_MOVES);
  const back = await ben.reconnect();
  back.send("reconnect", { matchId });
  const snapshot = await back.wait("reconnect");
  expect(snapshot.state).toEqual(ben.view);
  expect(snapshot.result).toEqual(await anna.wait("matchEnd"));
  expect(snapshot.result).toMatchObject({ winnerId: "guest-anna", reason: "cleared" });
});

test("time-out: the most foundation cards win", async () => {
  const [anna, ben] = await startMatch(server.port, "timed");
  const { startsAt, endsAt } = await anna.wait("matchFound");
  expect(endsAt).toBe(startsAt + 2_500);
  // The 28th move puts the first card on a foundation.
  await ben.playAll(WINNING_MOVES.slice(0, 28));
  const end = { winnerId: "guest-ben", reason: "timeout" };
  expect(await anna.wait("matchEnd")).toMatchObject(end);
  expect(await ben.wait("matchEnd")).toMatchObject(end);
});

test("time-out: without any foundation cards it is a draw", async () => {
  const [anna, ben] = await startMatch(server.port, "timed");
  await ben.playAll(WINNING_MOVES.slice(0, 10));
  const end = { winnerId: null, reason: "timeout" };
  expect(await anna.wait("matchEnd")).toMatchObject(end);
  expect((await history(ben)).ends).toMatchObject([end]);
});

/** The format and the time limit that a new match has. Both players must be told the same. */
async function formatAndLimit(host: TestPlayer, friend: TestPlayer) {
  const read = async (player: TestPlayer) => {
    const { format, startsAt, endsAt } = await player.wait("matchFound");
    return { format, limitMs: endsAt === null ? null : endsAt - startsAt };
  };
  const forHost = await read(host);
  expect(await read(friend)).toEqual(forHost);
  return forHost;
}

test("a 2-minute match lasts 2 minutes, whatever the setting for other matches says", async () => {
  for (const [room, singleMs] of [
    ["friendMatch", 600_000],
    ["fromEnv", 300_000],
    ["noLimit", null],
  ] as const) {
    const timed = await startMatch(server.port, room, { format: "timeLimit" });
    expect(await formatAndLimit(...timed)).toEqual({ format: "timeLimit", limitMs: 120_000 });
    const single = await startMatch(server.port, room, { format: "single" });
    expect(await formatAndLimit(...single)).toEqual({ format: "single", limitMs: singleMs });
  }
});

test("a 2-minute match can be cleared before time, and undo is free", async () => {
  const [anna, ben] = await startMatch(server.port, undefined, { format: "timeLimit" });
  const { mode, matchId } = await anna.wait("matchFound");
  expect(mode).toBe("friend");
  await anna.play(firstMove);
  await anna.undo();
  expect(await anna.wait("undoAccepted")).toMatchObject({ penaltyMs: 0 });
  await anna.playAll(WINNING_MOVES);
  expect(await ben.wait("matchEnd")).toMatchObject({ winnerId: "guest-anna", reason: "cleared" });
  ben.send("reconnect", { matchId });
  expect(await ben.wait("reconnect")).toMatchObject({ format: "timeLimit", series: null });
});

test("a 2-minute match ends by itself: on foundation cards, or in a draw without any", async () => {
  // Shortened, because 2 minutes are too long to wait. match.test.ts uses the real length.
  const limit = vi.spyOn(MATCH_FORMATS.timeLimit, "timeLimitMs", "get");
  limit.mockReturnValue(900);
  try {
    // The 28th move puts the first card on a foundation.
    for (const [moves, winnerId] of [
      [28, "guest-ben"],
      [10, null],
    ] as const) {
      const [anna, ben] = await startMatch(server.port, undefined, { format: "timeLimit" });
      await ben.playAll(WINNING_MOVES.slice(0, moves));
      const end = { winnerId, reason: "timeout" };
      expect(await anna.wait("matchEnd")).toMatchObject(end);
      expect(await ben.wait("matchEnd")).toMatchObject(end);
    }
  } finally {
    limit.mockRestore();
  }
});

test("the friend cannot change the format", async () => {
  for (const [chosen, wanted] of [
    ["single", "timeLimit"],
    ["timeLimit", "single"],
  ] as const) {
    const host = await TestPlayer.create(server.port, "anna", undefined, { format: chosen });
    const options = { format: wanted };
    const friend = await TestPlayer.join(server.port, "ben", host.room.roomId, options);
    expect((await formatAndLimit(host, friend)).format).toBe(chosen);
  }
});

test("a missing or unknown format is played as a single game", async () => {
  const badFormats = [
    ...["constructor", "__proto__", "toString", "", "TIMELIMIT", " timeLimit", "arena"],
    ...[null, 0, 1, true, {}, [], ["timeLimit"], { format: "timeLimit" }],
    "bestof3",
  ];
  const badOptions = [
    ...[undefined, {}, [], ["timeLimit"], { Format: "timeLimit" }],
    { timeLimitMs: 1, mode: "ranked", maxClients: 9 },
    ...badFormats.map((format) => ({ format })),
  ];
  for (const options of badOptions) {
    const host = await TestPlayer.create(server.port, "anna", undefined, options);
    const friend = await TestPlayer.join(server.port, "ben", host.room.roomId);
    expect(await formatAndLimit(host, friend), JSON.stringify(options)).toEqual({
      format: "single",
      limitMs: 600_000,
    });
    expect((await host.wait("matchFound")).mode).toBe("friend");
  }
});

test("options that only a handcrafted client can send are played as a single game", async () => {
  // The JSON is sent as it is, because the SDK cannot send these.
  for (const body of ["null", "7", '"timeLimit"', '{"__proto__":{"format":"timeLimit"}}']) {
    const url = `http://127.0.0.1:${server.port}/matchmake/create/friendMatch`;
    const headers = { "Content-Type": "application/json", Authorization: "Bearer guest:anna" };
    const response = await fetch(url, { method: "POST", headers, body });
    const client = createClient(server.port, "anna");
    const host = await client.consumeSeatReservation((await response.json()) as never);
    const found = new Promise((resolve) => host.onMessage("matchFound", resolve));
    host.onMessage("*", () => {});
    await TestPlayer.join(server.port, "ben", host.roomId);
    expect(await found, body).toMatchObject({ format: "single" });
  }
});

test("moves before the start are refused", async () => {
  const [anna] = await startMatch(server.port, "slowStart");
  const { startsAt, state } = await anna.wait("matchFound");
  anna.send("move", { seq: 0, move: firstMove });
  expect(await anna.wait("moveRejected")).toMatchObject({
    seq: 0,
    reason: "matchNotRunning",
    state,
  });
  await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(startsAt));
  await anna.play(firstMove);
  await anna.sync();
  expect(anna.all("moveRejected")).toHaveLength(1);
});

test("malformed messages change nothing and do not end the match", async () => {
  const [anna, ben] = await startMatch(server.port);
  const garbage = [undefined, null, 1, "x", [], {}, { seq: 0 }, { seq: "0", move: firstMove }];
  for (const type of [
    "move",
    "clockSync",
    "reconnect",
    "powerUpUsed",
    "joinQueue",
    "hack",
    7,
    "undo",
  ]) {
    for (const payload of garbage) anna.room.send(type, payload);
  }
  const badMoves = [null, { type: "x" }, { type: "draw", x: 1 }, { type: "wasteToTableau", to: 9 }];
  for (const move of badMoves) anna.room.send("move", { seq: 0, move });
  anna.room.send("clockSync", { clientSentAt: Number.NaN });
  await anna.sync();

  const rejected = anna.all("moveRejected");
  // The bad moves, and `{ seq: 0 }` without a move. The undo has nothing to undo.
  expect(rejected.filter(({ reason }) => reason === "malformed")).toHaveLength(badMoves.length + 1);
  expect(rejected.filter(({ reason }) => reason === "nothingToUndo")).toHaveLength(1);
  // Besides those only inviteCreated, matchFound and the answer to `sync`.
  expect(anna.received).toHaveLength(rejected.length + 3);
  // Colyseus requests reach the same handlers. Their answer must not give anything away.
  expect(await anna.room.request("move", { seq: 1, move: null })).toBeFalsy();
  await anna.play(firstMove);
  await ben.wait("opponentProgress");
});

test("a client that floods the server is disconnected and nobody else is", async () => {
  const [anna, ben] = await startMatch(server.port, "normalRate");
  for (let count = 0; count < 500; count++) anna.room.send("move", { seq: 999, move: firstMove });
  await vi.waitFor(() => expect(anna.closeCodes).toEqual([4002]), { timeout: 3_000 });
  expect(ben.closeCodes).toEqual([]);
  expect(await ben.wait("matchEnd")).toMatchObject({ winnerId: "guest-ben", reason: "forfeit" });
});

test("a message that is too large disconnects the client", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  const [anna, ben] = await startMatch(server.port, "shortGrace");
  anna.room.send("move", { seq: 0, move: "x".repeat(2_000) });
  expect(await ben.wait("matchEnd")).toMatchObject({ winnerId: "guest-ben", reason: "forfeit" });
});

test("clockSync answers with the server time", async () => {
  const host = await TestPlayer.create(server.port, "anna");
  host.send("clockSync", { clientSentAt: 123.5 });
  const { clientSentAt, serverTime } = await host.wait("clockSync");
  expect(clientSentAt).toBe(123.5);
  expect(Math.abs(serverTime - Date.now())).toBeLessThan(1_000);
});

test("only a logged-in player with the invite code gets into a match", async () => {
  const { port } = server;
  const hosts = [await TestPlayer.create(port, "anna"), await TestPlayer.create(port, "ben")];
  const codes = hosts.map(({ room }) => room.roomId);
  expect(codes[0]).toMatch(/^[\w-]{22}$/);
  expect(codes[0]).not.toBe(codes[1]);

  await expect(TestPlayer.join(port, "not a name", codes[0] as string)).rejects.toThrow(
    "unauthorized",
  );
  const stranger = createClient(port, "carl");
  await expect(stranger.join("friendMatch")).rejects.toThrow();
  expect(codes).not.toContain((await stranger.joinOrCreate("friendMatch")).roomId);
  stranger.auth.token = undefined as never;
  await expect(stranger.joinById(codes[0] as string)).rejects.toThrow("unauthorized");
});

test("a player cannot join their own invite, and the friend still can", async () => {
  const host = await TestPlayer.create(server.port, "anna");
  await expect(TestPlayer.join(server.port, "anna", host.room.roomId)).rejects.toThrow(
    "alreadyInMatch",
  );
  await TestPlayer.join(server.port, "ben", host.room.roomId);
  await host.wait("matchFound");
  await expect(TestPlayer.join(server.port, "carl", host.room.roomId)).rejects.toThrow();
});

test("the match waits for a host who left the app to share the invite", async () => {
  const host = await TestPlayer.create(server.port, "anna", "shortGrace");
  await host.loseConnection();
  // Longer than the grace period: a waiting host has as long as the invite.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const friend = await TestPlayer.join(server.port, "ben", host.room.roomId);
  await friend.sync();
  expect(friend.all("matchFound")).toEqual([]);
  const back = await host.reconnect();
  await Promise.all([back.wait("matchFound"), friend.wait("matchFound")]);
  await back.play(firstMove);
});

test("a friend who leaves before the start makes room for another", async () => {
  const host = await TestPlayer.create(server.port, "anna");
  await host.loseConnection();
  const ben = await TestPlayer.join(server.port, "ben", host.room.roomId);
  await ben.room.leave();
  await TestPlayer.join(server.port, "carl", host.room.roomId);
  const back = await host.reconnect();
  expect((await back.wait("matchFound")).opponents).toMatchObject([{ playerId: "guest-carl" }]);
});

test("an invite ends when it expires or when the host leaves", async () => {
  const expired = await TestPlayer.create(server.port, "anna", "shortInvite");
  const { code, expiresAt } = await expired.wait("inviteCreated");
  expect(code).toBe(expired.room.roomId);
  await vi.waitFor(() => expect(expired.closeCodes).toEqual([4000]));
  expect(expired.all("error")).toEqual([{ reason: "inviteExpired", fatal: true }]);
  expect(Math.abs(Date.now() - expiresAt)).toBeLessThan(500);
  await expect(TestPlayer.join(server.port, "ben", expired.room.roomId)).rejects.toThrow();

  const cancelled = await TestPlayer.create(server.port, "anna");
  await cancelled.room.leave();
  await expect(TestPlayer.join(server.port, "ben", cancelled.room.roomId)).rejects.toThrow();
});

test("undo works over the network, is stored, and the card can be drawn again", async () => {
  const [anna, ben] = await startMatch(server.port);
  await anna.playAll(WINNING_MOVES.slice(0, 8));
  const { view } = anna;
  await anna.play({ type: "draw" });
  const drawn = anna.all("moveAccepted").at(-1)?.revealed;
  await anna.undo();
  expect(anna.view).toEqual({ ...view, moveCount: 10 });
  await anna.play({ type: "draw" });
  expect(anna.all("moveAccepted").at(-1)).toEqual({ seq: 10, revealed: drawn });
  expect((await history(anna)).moves.slice(-3).map(({ seq, move }) => [seq, move.type])).toEqual([
    [8, "draw"],
    [9, "undo"],
    [10, "draw"],
  ]);
  expect(ben.all("undoAccepted")).toEqual([]);
});

test("a move, an undo or a resignation for another match is ignored", async () => {
  const [anna, ben] = await startMatch(server.port);
  const { matchId } = await anna.wait("matchFound");
  await anna.play(firstMove);
  for (const other of ["other", "", null, 1, {}]) {
    const late = { matchId: other as string };
    anna.send("move", { seq: 1, move: { type: "draw" }, ...late });
    anna.send("undo", { seq: 1, ...late });
    anna.send("resign", late);
  }
  await anna.sync();
  expect(anna.all("moveAccepted")).toHaveLength(1);
  expect(anna.all("moveRejected")).toEqual([]);
  expect(anna.all("undoAccepted")).toEqual([]);
  expect(anna.all("matchEnd")).toEqual([]);

  anna.send("undo", { seq: 1, matchId });
  await anna.wait("undoAccepted");
  anna.send("move", { seq: 2, move: firstMove, matchId });
  await anna.wait("moveAccepted", 2);
  anna.send("resign", { matchId });
  expect(await ben.wait("matchEnd")).toMatchObject({ winnerId: "guest-ben", reason: "forfeit" });
});

test("resigning loses at once, and the player still gets the result", async () => {
  const [anna, ben] = await startMatch(server.port);
  anna.send("resign", {});
  const end = await anna.wait("matchEnd");
  expect(end).toMatchObject({
    winnerId: "guest-ben",
    reason: "forfeit",
    forfeit: { playerId: "guest-anna", kind: "quit" },
  });
  expect(await ben.wait("matchEnd")).toEqual(end);
});

test("asking for snapshots does not show the opponent's moves any sooner", async () => {
  const [anna, ben] = await startMatch(server.port, "slowProgress");
  const { matchId, progress } = await anna.wait("matchFound");
  await ben.playAll(WINNING_MOVES.slice(0, 20));
  anna.send("reconnect", { matchId });
  expect((await anna.wait("reconnect")).progress).toEqual(progress);
  expect(anna.all("opponentProgress")).toEqual([]);
});

test("with an undo penalty, the match waits until the opponent can no longer be faster", async () => {
  // Friend matches have no penalty, but they are the only matches there are so far.
  const rules = vi.spyOn(MATCH_RULES.friend, "undoPenaltyMs", "get");
  rules.mockReturnValue(400);
  try {
    const [anna, ben] = await startMatch(server.port);
    await anna.play(firstMove);
    await anna.undo();
    await anna.playAll(WINNING_MOVES);
    await vi.waitFor(() => expect(ben.all("opponentProgress").at(-1)?.clearedAt).not.toBeNull());
    expect(ben.all("matchEnd")).toEqual([]);
    const end = await ben.wait("matchEnd");
    expect(end).toMatchObject({ winnerId: "guest-anna", reason: "cleared" });
    expect(end.endedAt).toBe(ben.all("opponentProgress").at(-1)?.clearedAt);
  } finally {
    rules.mockRestore();
  }
});
