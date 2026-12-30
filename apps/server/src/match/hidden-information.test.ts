import {
  type Card,
  type GameState,
  type MatchFormat,
  toBoardShape,
  toVisibleState,
} from "@solitaire-clash/shared";
import { expect, test, vi } from "vitest";
import {
  SERIES_SEEDS,
  startMatch,
  startTestServer,
  TEST_SEED,
  TestPlayer,
  WINNING_MOVES,
  winningMoves,
  winningStates,
} from "./test-helpers.ts";

/** The Colyseus code for a normal message. Synchronized state would use other codes. */
const ROOM_DATA = 13;

test.each<MatchFormat>(["single", "timeLimit"])(
  "in a full match (%s) nobody receives a hidden card, the seed or an opponent's card",
  checkFullMatch,
);

/** Collects everything that the server prints from now on. */
function captureOutput(): string[] {
  const output: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      output.push(args.map(String).join(" "));
    });
  }
  return output;
}

async function checkFullMatch(format: MatchFormat): Promise<void> {
  const output = captureOutput();
  const server = await startTestServer();
  try {
    const [anna, ben] = await startMatch(server.port, undefined, { format });
    expect(await anna.wait("matchFound")).toMatchObject({ format, series: null });
    // Anna plays the whole game, and her app is closed and started again once.
    const annaPlays = async () => {
      await anna.playAll(WINNING_MOVES.slice(0, 100));
      await anna.loseConnection();
      const back = await TestPlayer.returnWith(server.port, anna.room.reconnectionToken);
      back.send("reconnect", { matchId: (await anna.wait("matchFound")).matchId });
      await back.wait("reconnect");
      await back.playAll(WINNING_MOVES.slice(100));
      return back;
    };
    // Ben stops early, so Anna turns over many cards that he must never see.
    const benPlays = async () => {
      await ben.playAll(WINNING_MOVES.slice(0, 30));
      ben.send("move", { seq: 30, move: { type: "recycle" } });
      await ben.wait("moveRejected");
    };
    const [annaBack] = await Promise.all([annaPlays(), benPlays()]);
    await Promise.all([annaBack.wait("matchEnd"), ben.wait("matchEnd")]);

    const start = server.store.starts[0];
    if (start === undefined) throw new Error("The match was not stored");
    const states = winningStates(start.transform);
    expect(countHidden(states[30] as GameState)).toBeGreaterThan(10);

    // Each player gets one reveal for each of their own moves that turned a card over, no others.
    const revealing = (moveCount: number) =>
      WINNING_MOVES.slice(0, moveCount).flatMap((_, seq) =>
        countHidden(states[seq + 1] as GameState) < countHidden(states[seq] as GameState)
          ? [seq]
          : [],
      );
    const revealed = (player: TestPlayer) =>
      player.all("moveAccepted").flatMap(({ seq, revealed }) => (revealed.length > 0 ? [seq] : []));
    expect([...revealed(anna), ...revealed(annaBack)]).toEqual(revealing(WINNING_MOVES.length));
    expect(revealed(ben)).toEqual(revealing(30));
    // Ben knows exactly the cards he turned over himself.
    const bensCards = new Set(cardsIn(ben.received).map((card) => JSON.stringify(card)));
    expect(bensCards.size).toBeLessThanOrEqual(52 - countHidden(states[30] as GameState));

    for (const player of [anna, annaBack, ben]) {
      checkMessages(player, states);
      // Nothing arrived outside the messages checked above, such as synchronized state.
      expect(player.frames.every((frame) => frame[0] === ROOM_DATA)).toBe(true);
      expect(player.frames).toHaveLength(player.received.length);
      const bytes = Buffer.concat(player.frames).toString("latin1");
      const opponent = player === ben ? anna : ben;
      const secrets = [TEST_SEED, start.dealId, "seed", "transform", "swap"];
      for (const secret of [...secrets, opponent.room.sessionId]) {
        expect(bytes).not.toContain(secret);
      }
    }
    expect(output.join("\n")).not.toContain(TEST_SEED);
    expect(output.join("\n")).not.toMatch(/suit|rank|swap/);
  } finally {
    await server.stop();
  }
}

test("in every game of a series nobody receives hidden cards, seeds or anything about a later deal", async () => {
  const output = captureOutput();
  const server = await startTestServer({ shortBreak: { seriesBreakMs: 800 } }, SERIES_SEEDS);
  try {
    let [anna, ben] = await startMatch(server.port, "shortBreak", { format: "bestOf3" });
    const gamesOfAnna: TestPlayer["received"][] = [];
    const gamesOfBen: TestPlayer["received"][] = [];
    const connections = [anna, ben];

    // Anna and Ben win one game each, and Anna wins the last one. Both lose their connection
    // between two games once, which brings extra snapshots.
    for (const gameNumber of [1, 2, 3]) {
      const seed = SERIES_SEEDS[dealNumber(server.store.starts.at(-1)?.dealId)] as string;
      const moves = winningMoves(seed);
      const [winner, loser] = gameNumber === 2 ? [ben, anna] : [anna, ben];
      await Promise.all([winner.playAll(moves), loser.playAll(moves.slice(0, 20))]);
      const ends = await Promise.all([anna.wait("matchEnd"), ben.wait("matchEnd")]);
      expect(ends.map(({ series }) => series?.gameNumber)).toEqual([gameNumber, gameNumber]);
      if (gameNumber === 3) break;

      // Everything up to here belongs to this game, so take it before the next one starts.
      expect(server.store.starts).toHaveLength(gameNumber);
      const gone = gameNumber === 1 ? anna : ben;
      const { matchId } = await gone.wait("matchFound");
      await gone.loseConnection();
      const back = await gone.reconnect();
      connections.push(back);
      back.send("reconnect", { matchId });
      await back.wait("reconnect");
      const stayed = gone === anna ? ben : anna;
      await stayed.sync();
      expect(server.store.starts).toHaveLength(gameNumber);
      const played = [...gone.received, ...back.received.splice(0)];
      const watched = stayed.received.splice(0);
      gamesOfAnna.push(gone === anna ? played : watched);
      gamesOfBen.push(gone === anna ? watched : played);
      if (gone === anna) anna = back;
      else ben = back;
      await Promise.all([anna.wait("matchFound"), ben.wait("matchFound")]);
    }
    gamesOfAnna.push(anna.received);
    gamesOfBen.push(ben.received);

    const { starts } = server.store;
    expect(new Set(starts.map(({ dealId }) => dealId)).size).toBe(3);
    for (const [index, { dealId, transform }] of starts.entries()) {
      const states = winningStates(transform, SERIES_SEEDS[dealNumber(dealId)]);
      for (const received of [gamesOfAnna[index], gamesOfBen[index]]) {
        expect(received?.length).toBeGreaterThan(20);
        // Compares each message with this game's deal, so a card of a later deal is found too.
        checkMessages({ received: received ?? [] }, states);
      }
    }
    for (const { frames } of connections) {
      expect(frames.every((frame) => frame[0] === ROOM_DATA)).toBe(true);
      const bytes = Buffer.concat(frames).toString("latin1");
      for (const secret of [...SERIES_SEEDS, "dev-", "seed", "transform", "swap", "dealId"]) {
        expect(bytes).not.toContain(secret);
      }
    }
    for (const seed of SERIES_SEEDS) expect(output.join("\n")).not.toContain(seed);
    expect(output.join("\n")).not.toMatch(/suit|rank|swap/);
  } finally {
    await server.stop();
  }
});

test("over a rematch nobody receives hidden cards, seeds or anything about the next deal", async () => {
  const output = captureOutput();
  const server = await startTestServer({ slowStart: { startDelayMs: 200 } }, SERIES_SEEDS);
  try {
    const [anna, ben] = await startMatch(server.port, "slowStart");
    await new Promise((resolve) => setTimeout(resolve, 200));
    const movesOf = (index: number) =>
      winningMoves(SERIES_SEEDS[dealNumber(server.store.starts[index]?.dealId)] as string);
    const { matchId } = await anna.wait("matchFound");
    await Promise.all([anna.playAll(movesOf(0)), ben.playAll(movesOf(0).slice(0, 20))]);
    await ben.wait("matchEnd");

    // Anna loses her connection while Ben already waits, which brings extra snapshots.
    ben.send("rematch", { matchId, wanted: true });
    await anna.wait("rematchUpdate", 2);
    await anna.loseConnection();
    const back = await anna.reconnect();
    back.send("reconnect", { matchId });
    await back.wait("rematchUpdate");
    back.send("rematch", { matchId, wanted: true });
    const { startsAt } = await back.wait("matchFound");
    await ben.wait("matchFound", 2);
    // Neither may the old ID show more than the new one.
    ben.send("reconnect", { matchId });
    await ben.wait("reconnect");
    await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(startsAt));
    await Promise.all([ben.playAll(movesOf(1)), back.playAll(movesOf(1).slice(0, 20))]);
    await Promise.all([ben.wait("matchEnd", 2), back.wait("matchEnd")]);

    const { starts } = server.store;
    expect(new Set(starts.map(({ dealId }) => dealId)).size).toBe(2);
    const [first, second] = starts.map(({ dealId, transform }) =>
      winningStates(transform, SERIES_SEEDS[dealNumber(dealId)]),
    ) as [GameState[], GameState[]];
    const split = ({ received }: TestPlayer) => {
      const next = received.findLastIndex(({ type }) => type === "matchFound");
      return [{ received: received.slice(0, next) }, { received: received.slice(next) }] as const;
    };
    const [bensFirst, bensSecond] = split(ben);
    const [annasBreak, annasSecond] = split(back);
    // Compares each message with the deal of its match, so a card of the next one is found too.
    for (const part of [anna, annasBreak, bensFirst]) checkMessages(part, first);
    for (const part of [annasSecond, bensSecond]) {
      expect(part.received.length).toBeGreaterThan(20);
      checkMessages(part, second);
    }
    for (const { frames, received } of [anna, back, ben]) {
      expect(frames.every((frame) => frame[0] === ROOM_DATA)).toBe(true);
      expect(frames).toHaveLength(received.length);
      const bytes = Buffer.concat(frames).toString("latin1");
      for (const secret of [...SERIES_SEEDS, "dev-", "seed", "transform", "swap", "dealId"]) {
        expect(bytes).not.toContain(secret);
      }
    }
    for (const seed of SERIES_SEEDS) expect(output.join("\n")).not.toContain(seed);
    expect(output.join("\n")).not.toMatch(/suit|rank|swap/);
  } finally {
    await server.stop();
  }
});

function dealNumber(dealId = ""): number {
  return Number(dealId.replace("dev-", ""));
}

/** Compares every message with what the real game allows this player to know at that moment. */
function checkMessages(player: Pick<TestPlayer, "received">, states: readonly GameState[]): void {
  const shapes = states.map(toBoardShape);
  const visible = (moveCount: number) => toVisibleState(states[moveCount] as GameState);
  for (const { type, message } of player.received) {
    switch (type) {
      case "matchFound":
      case "reconnect": {
        const { state, progress, ...rest } = message;
        expect(state).toStrictEqual(visible(state.moveCount));
        expect(progress).toHaveLength(1);
        expect(shapes).toContainEqual(progress[0]?.board);
        expect(cardsIn([progress, rest])).toEqual([]);
        break;
      }
      case "moveRejected":
        expect(message.state).toStrictEqual(visible(message.seq));
        break;
      case "inviteCreated":
        expect(Object.keys(message).sort()).toEqual(["code", "expiresAt"]);
        break;
      case "moveAccepted": {
        expect(Object.keys(message).sort()).toEqual(["revealed", "seq"]);
        const [card, ...more] = message.revealed;
        expect(more).toEqual([]);
        if (card === undefined) break;
        expect(cardsIn(visible(message.seq))).not.toContainEqual(card);
        expect(cardsIn(visible(message.seq + 1))).toContainEqual(card);
        break;
      }
      case "clockSync":
        expect(Object.keys(message).sort()).toEqual(["clientSentAt", "serverTime"]);
        break;
      case "opponentProgress":
        expect(Object.keys(message).sort()).toEqual([
          "board",
          "clearedAt",
          "connected",
          "graceEndsAt",
          "playerId",
        ]);
        expect(shapes).toContainEqual(message.board);
        break;
      case "matchEnd":
        expect(Object.keys(message).sort()).toEqual(
          [
            ...["endedAt", "forfeit", "matchId", "rating", "reason", "series", "standings"],
            "winnerId",
          ].sort(),
        );
        expect(cardsIn(message)).toEqual([]);
        break;
      case "rematchUpdate": {
        const { wantedBy, ...rest } = message;
        expect(rest).toEqual({
          matchId: expect.any(String),
          expiresAt: expect.any(Number),
          closed: null,
        });
        for (const id of wantedBy) expect(["guest-anna", "guest-ben"]).toContain(id);
        break;
      }
      case "economyEvent":
        expect(Object.keys(message).sort()).toEqual(
          ["balances", "changes", "createdAt", "id", "items", "matchId", "reason", "type"].sort(),
        );
        expect(cardsIn(message)).toEqual([]);
        break;
      default:
        throw new Error(`Unexpected message ${type}`);
    }
  }
}

function countHidden(state: GameState): number {
  return state.tableau.reduce((total, { faceDown }) => total + faceDown.length, state.stock.length);
}

/** Every card anywhere inside a value. */
function cardsIn(value: unknown): Card[] {
  if (typeof value !== "object" || value === null) return [];
  if ("suit" in value || "rank" in value) return [value as Card];
  return Object.values(value).flatMap(cardsIn);
}
