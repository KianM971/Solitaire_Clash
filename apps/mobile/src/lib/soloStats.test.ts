import { describe, expect, it } from "vitest";
import { createSoloStats, winRate } from "./soloStats.ts";

function setup(saved = new Map<string, unknown>()) {
  const storage = {
    read: (key: string) => saved.get(key),
    write: (key: string, value: boolean | string) => void saved.set(key, value),
  };
  const open = () => createSoloStats(storage);
  return { saved, open, store: open() };
}

describe("solo stats", () => {
  it("counts wins, the fastest one and the streak", () => {
    const { store } = setup();
    for (const time of [90_000, 60_000, 75_000]) {
      store.getState().begin();
      store.getState().win(time);
    }
    expect(store.getState()).toMatchObject({
      played: 3,
      won: 3,
      fastestWinMs: 60_000,
      streak: 3,
      bestStreak: 3,
    });
  });

  it("counts a game that was given up as a loss, once, and keeps the best streak", () => {
    const { store } = setup();
    const { begin, win, giveUp } = store.getState();
    begin();
    win(1000);
    begin();
    giveUp();
    giveUp(); // "New game" first, then leaving the screen.
    expect(store.getState()).toMatchObject({ played: 2, won: 1, streak: 0, bestStreak: 1 });
    expect(winRate(store.getState())).toBe(50);
  });

  it("does not count a game before it is over, or a deal nobody played", () => {
    const { store } = setup();
    store.getState().giveUp();
    expect(winRate(store.getState())).toBeNull();
    store.getState().begin();
    expect(store.getState().played).toBe(0);
  });

  it("keeps everything after a restart, and a game that was still running is lost", () => {
    const { store, open } = setup();
    const { begin, win } = store.getState();
    begin();
    win(5000);
    expect(open().getState()).toMatchObject({ played: 1, won: 1, fastestWinMs: 5000, streak: 1 });
    begin();
    expect(open().getState()).toMatchObject({ played: 2, won: 1, streak: 0, running: false });
  });

  it("starts from zero when the saved stats are damaged or cannot be read", () => {
    for (const damaged of ["{", "null", "[]", '{"played":-1}', '{"played":"3"}', 7]) {
      const { store } = setup(new Map([["solitaireclash.soloStats", damaged]]));
      expect(store.getState()).toMatchObject({ played: 0, won: 0, fastestWinMs: null });
    }
    const broken = () => {
      throw new Error("no storage");
    };
    const store = createSoloStats({ read: broken, write: broken });
    store.getState().begin();
    store.getState().win(1000);
    expect(store.getState().won).toBe(1);
  });
});
