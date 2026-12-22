import {
  createDeal,
  createGame,
  isCleared,
  type Move,
  NO_TRANSFORM,
  toVisibleState,
} from "@solitaire-clash/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeConnection } from "../../net/fake/fakeTransport.ts";
import { position } from "../../test/positions.ts";
import { clearingGame } from "../../testing/deals.ts";
import { planAutoComplete } from "../single-player/autoComplete.ts";
import { autoCompleteStep, canAutoComplete } from "./autoComplete.ts";
import { createMatchClient } from "./matchStore.ts";

const HIGH_BLACK_LEFT = { hearts: 13, diamonds: 13, spades: 10, clubs: 10 } as const;

describe("canAutoComplete", () => {
  it("waits until nothing is face down", () => {
    expect(canAutoComplete(toVisibleState(createGame(createDeal(clearingGame().seed))))).toBe(
      false,
    );
    const open = position({ foundations: HIGH_BLACK_LEFT, columns: ["|13S"], stock: "11S 12S" });
    expect(canAutoComplete(toVisibleState(open))).toBe(true);
  });

  it("does not promise anything about a Draw-3 stock it cannot see", () => {
    const stock = position({ drawCount: 3, foundations: HIGH_BLACK_LEFT, stock: "11S 12S 13S" });
    const empty = position({ drawCount: 3, foundations: HIGH_BLACK_LEFT, columns: ["|11S"] });
    expect(canAutoComplete(toVisibleState(stock))).toBe(false);
    expect(canAutoComplete(toVisibleState(empty))).toBe(true);
  });
});

describe("auto-complete against a server", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("clears the deal with answers that take a while, with the same moves as a solo game", () => {
    const { seed, moves } = clearingGame();
    const { transport, server } = createFakeConnection({
      server: {
        seed,
        transform: NO_TRANSFORM,
        timeLimitMs: null,
        startDelayMs: 0,
        matchmakingDelayMs: 0,
        bot: { enabled: false },
      },
      link: { latencyMs: 60, jitterMs: 0 },
    });
    const client = createMatchClient(transport, { log: () => {} });
    client.findMatch({ mode: "ranked" });
    vi.advanceTimersByTime(1000);
    const game = () => {
      const { game: current } = client.store.getState();
      if (current === null) throw new Error("No game");
      return current;
    };

    // By hand until the button appears.
    for (const move of moves) {
      if (canAutoComplete(game().history.state)) break;
      expect(client.play(move)).toBe("applied");
      vi.advanceTimersByTime(200);
    }
    // The fake server knows every card, so there it can plan ahead like a solo game does.
    const full = server.fullStateForTests();
    const plan = full === null ? null : planAutoComplete(full);
    expect(plan?.some((move) => move.type === "draw")).toBe(true);

    const played: Move[] = [];
    let waits = 0;
    while (!isCleared(game().history.state)) {
      const step = autoCompleteStep(game());
      if (step === null) throw new Error("Stuck");
      if (step === "wait") {
        waits++;
      } else {
        expect(client.play(step)).toBe("applied");
        played.push(step);
      }
      expect(played.length + waits).toBeLessThan(3000);
      vi.advanceTimersByTime(20);
    }
    vi.advanceTimersByTime(1000);

    expect(played).toEqual(plan);
    expect(waits).toBeGreaterThan(0);
    expect(client.store.getState().lastRejection).toBeNull();
    client.leave();
  });
});
