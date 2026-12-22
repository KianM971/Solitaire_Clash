import {
  applyMove,
  createDeal,
  createGame,
  DEAL_TRANSFORMS,
  isCleared,
  type MatchSnapshot,
  toVisibleState,
} from "@solitaire-clash/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectToGhostRace } from "./connect.ts";
import { chooseBotMove } from "./fake/bot.ts";
import { GHOST_RACE_SEEDS, ghostRaceOptions } from "./ghostRace.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("the first race against a ghost", () => {
  it("only uses deals that can be cleared", () => {
    for (const seed of GHOST_RACE_SEEDS) {
      for (const transform of DEAL_TRANSFORMS) {
        let state = createGame(createDeal(seed, transform));
        const memory = { idleRecycles: 0 };
        for (let moves = 0; moves < 200 && !isCleared(state); moves++) {
          const move = chooseBotMove(toVisibleState(state), memory);
          if (move === null) break;
          const result = applyMove(state, move);
          if (!result.ok) break;
          state = result.state;
        }
        expect(isCleared(state)).toBe(true);
      }
    }
    // 64 whole games: too much for the usual 5 seconds on a slow PC.
  }, 60_000);

  it("picks one of them for any random number", () => {
    for (const random of [0, 0.5, 0.999]) {
      expect(GHOST_RACE_SEEDS).toContain(ghostRaceOptions(() => random).server?.seed);
    }
  });

  it("starts at once on the phone, even when a real server is set, and is labeled a ghost", () => {
    vi.useFakeTimers();
    vi.stubEnv("EXPO_PUBLIC_SERVER_URL", "http://192.168.1.20:2567");
    const { transport } = connectToGhostRace();
    let found: MatchSnapshot | null = null;
    transport.onMessage("matchFound", (snapshot) => {
      found = snapshot;
    });
    transport.send("joinQueue", { mode: "casual" });
    vi.advanceTimersByTime(50);
    expect(found).toMatchObject({
      mode: "casual",
      opponents: [{ isGhost: true }],
      rules: { rated: false, undoPenaltyMs: 0 },
    });
    transport.leave();
  });
});
