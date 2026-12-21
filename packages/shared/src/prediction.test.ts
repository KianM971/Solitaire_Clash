import { describe, expect, test } from "vitest";
import type { Card } from "./cards.ts";
import { createDeal } from "./deal.ts";
import { addToHistory, startHistory, undoLast } from "./history.ts";
import { createRandom } from "./random.ts";
import {
  applyMove,
  canAutoComplete,
  fillRevealed,
  legalMoves,
  type Move,
  nextAutoMove,
  predictMove,
  validateMove,
} from "./rules.ts";
import {
  createGame,
  type GameState,
  isCleared,
  type PredictedState,
  toVisibleState,
  type VisibleState,
} from "./state.ts";
import { cards, play, position, randomGame, testSeed } from "./test-helpers.ts";

const draw: Move = { type: "draw" };

describe("predictMove", () => {
  test("several draws in a row need no answer in between", () => {
    const state = position({ stock: "3C 2C 1C" });
    let view = predictMove(predictMove(toVisibleState(state), draw), draw);
    expect(view.waste).toEqual([
      { pendingSeq: 0, index: 0 },
      { pendingSeq: 1, index: 0 },
    ]);
    expect(view.stockCount).toBe(1);
    // The answers fill in the right card, in any order.
    view = fillRevealed(view, 1, cards("2C"));
    expect(view.waste).toEqual([{ pendingSeq: 0, index: 0 }, ...cards("2C")]);
    view = fillRevealed(view, 0, cards("1C"));
    expect(view).toEqual(toVisibleState(play(play(state, draw), draw)));
  });

  test("three cards drawn at once keep their order", () => {
    const state = position({ stock: "3C 2C 1C", drawCount: 3 });
    const view = fillRevealed(predictMove(toVisibleState(state), draw), 0, cards("1C 2C 3C"));
    expect(view.waste).toEqual(cards("1C 2C 3C"));
  });

  test("an unknown card can neither be moved nor be a target yet", () => {
    const state = position({ columns: ["12H|1S", "|2S 1D"], stock: "5C", waste: "11S" });
    const view = predictMove(toVisibleState(state), { type: "tableauToFoundation", from: 0 });
    expect(validateMove(view, { type: "tableauToFoundation", from: 0 })).toBe("pending");
    expect(validateMove(view, { type: "tableauToTableau", from: 0, to: 2, count: 1 })).toBe(
      "pending",
    );
    const ontoIt: Move = { type: "wasteToTableau", to: 0 };
    expect(validateMove(view, ontoIt)).toBe("pending");
    expect(legalMoves(view)).not.toContainEqual(ontoIt);
    expect(() => predictMove(view, ontoIt)).toThrow("pending");
    // Everything else goes on.
    expect(validateMove(view, { type: "tableauToFoundation", from: 1 })).toBeNull();
    expect(validateMove(fillRevealed(view, 0, cards("12H")), ontoIt)).toBeNull();
  });

  test("refuses illegal moves", () => {
    const view = toVisibleState(position({ stock: "1C" }));
    expect(() => predictMove(view, { type: "recycle" })).toThrow("stockNotEmpty");
  });
});

describe("fillRevealed", () => {
  test("does nothing if the cards were recycled away", () => {
    let view = predictMove(toVisibleState(position({ stock: "1C" })), draw);
    view = predictMove(view, { type: "recycle" });
    expect(fillRevealed(view, 0, cards("1C"))).toBe(view);
  });

  test("refuses too few cards", () => {
    const view = predictMove(toVisibleState(position({ stock: "1C" })), draw);
    expect(() => fillRevealed(view, 0, [])).toThrow("No card 0");
  });
});

/** What the server answers to one action. Null means an undo, which reveals nothing. */
interface Answer {
  readonly seq: number;
  readonly revealed: readonly Card[] | null;
}

test.each([1, 3] as const)(
  "a client that plays ahead of slow answers ends up where the server is (draw %i)",
  (drawCount) => {
    let undos = 0;
    let playedAhead = 0;
    for (let game = 0; game < 40; game++) {
      const random = createRandom(testSeed(5_000 + game));
      const deal = createGame(createDeal(testSeed(game)), { drawCount });
      let server = startHistory<GameState>(deal);
      let client = startHistory<PredictedState>(toVisibleState(deal));
      const onTheWay: Answer[] = [];

      const receive = () => {
        const answer = onTheWay.shift();
        if (answer === undefined || answer.revealed === null) return;
        const { seq, revealed } = answer;
        const fill = (view: PredictedState) => fillRevealed(view, seq, revealed);
        client = { state: fill(client.state), past: client.past.map(fill) };
      };

      for (let step = 0; step < 200; step++) {
        const seq = client.state.moveCount;
        // The server handles everything in order, so it is always at the client's own number.
        expect(server.state.moveCount).toBe(seq);
        const undone = random() % 4 === 0 ? undoLast(client) : null;
        if (undone !== null) {
          client = undone;
          server = undoLast(server) as typeof server;
          onTheWay.push({ seq, revealed: null });
          undos++;
        } else {
          const legal = legalMoves(client.state);
          const move = legal[random() % legal.length];
          if (move !== undefined) {
            if (onTheWay.length > 0) playedAhead++;
            client = addToHistory(client, predictMove(client.state, move));
            const played = applyMove(server.state, move);
            // What the client thinks is legal really is, even with unknown cards around.
            if (!played.ok) throw new Error(`${JSON.stringify(move)}: ${played.reason}`);
            server = addToHistory(server, played.state);
            onTheWay.push({ seq, revealed: played.revealed });
          }
        }
        while (onTheWay.length > 6 || (onTheWay.length > 0 && random() % 3 === 0)) receive();
      }
      while (onTheWay.length > 0) receive();
      expect(client.state).toEqual(toVisibleState(server.state));
      expect(client.past).toEqual(server.past.map(toVisibleState));
    }
    expect(undos).toBeGreaterThan(500);
    expect(playedAhead).toBeGreaterThan(1_000);
  },
);

describe("auto-complete", () => {
  /** Plays auto-complete to the end like a client would, without looking at hidden cards. */
  function finish(start: GameState): number {
    let state = start;
    let moves = 0;
    while (!isCleared(state)) {
      const move = nextAutoMove(toVisibleState(state));
      if (move === null || moves > 1_000) throw new Error("Stuck");
      state = play(state, move);
      moves++;
    }
    expect(nextAutoMove(toVisibleState(state))).toBeNull();
    return moves;
  }

  test("always clears the deal once it is offered", () => {
    let offered = 0;
    for (let game = 0; game < 400; game++) {
      for (const { after } of randomGame(game, 1, 300)) {
        if (!canAutoComplete(toVisibleState(after))) continue;
        offered++;
        finish(after);
        break;
      }
    }
    expect(offered).toBeGreaterThan(5);
  });

  test("is not offered while a card is face down or after the deal is cleared", () => {
    const view = (state: GameState): VisibleState => toVisibleState(state);
    expect(canAutoComplete(view(position({ columns: ["2C|1C"] })))).toBe(false);
    expect(canAutoComplete(view(position({ columns: ["|1C"] })))).toBe(true);
    const all = { clubs: 13, diamonds: 13, hearts: 13, spades: 13 };
    expect(canAutoComplete(view(position({ foundations: all })))).toBe(false);
  });

  test("with Draw-3 it waits until the stock and waste are empty", () => {
    const drawCount = 3;
    expect(canAutoComplete(toVisibleState(position({ stock: "1C", drawCount })))).toBe(false);
    expect(canAutoComplete(toVisibleState(position({ waste: "1C", drawCount })))).toBe(false);
    expect(canAutoComplete(toVisibleState(position({ columns: ["|1C"], drawCount })))).toBe(true);
  });

  test("waits for a card that is still unknown instead of drawing past it", () => {
    const view = predictMove(toVisibleState(position({ stock: "2C 1C" })), draw);
    expect(nextAutoMove(view)).toBeNull();
    expect(nextAutoMove(fillRevealed(view, 0, cards("1C")))).toEqual({ type: "wasteToFoundation" });
  });
});
