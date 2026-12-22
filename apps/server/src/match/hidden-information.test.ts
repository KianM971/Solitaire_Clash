import {
  type Card,
  type GameState,
  type MatchFormat,
  toBoardShape,
  toVisibleState,
} from "@solitaire-clash/shared";
import { expect, test, vi } from "vitest";
import {
  startMatch,
  startTestServer,
  TEST_SEED,
  type TestPlayer,
  WINNING_MOVES,
  winningStates,
} from "./test-helpers.ts";

/** The Colyseus code for a normal message. Synchronized state would use other codes. */
const ROOM_DATA = 13;

test.each<MatchFormat>(["single", "timeLimit"])(
  "in a full match (%s) nobody receives a hidden card, the seed or an opponent's card",
  checkFullMatch,
);

async function checkFullMatch(format: MatchFormat): Promise<void> {
  const output: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      output.push(args.map(String).join(" "));
    });
  }
  const server = await startTestServer();
  try {
    const [anna, ben] = await startMatch(server.port, undefined, { format });
    expect(await anna.wait("matchFound")).toMatchObject({ format, series: null });
    // Anna plays the whole game and loses her connection once.
    const annaPlays = async () => {
      await anna.playAll(WINNING_MOVES.slice(0, 100));
      await anna.loseConnection();
      const back = await anna.reconnect();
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

/** Compares every message with what the real game allows this player to know at that moment. */
function checkMessages(player: TestPlayer, states: readonly GameState[]): void {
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
