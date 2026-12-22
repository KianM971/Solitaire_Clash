import { describe, expect, it } from "vitest";
import { createTimeLimitStats, isBetter, type TimeLimitResult } from "./timeLimitStats.ts";

const KEY = "solitaireclash.timeLimitBest";
const cards = (count: number): TimeLimitResult => ({ cleared: false, cards: count });
const cleared = (timeMs: number): TimeLimitResult => ({ cleared: true, timeMs });

function setup(saved = new Map<string, unknown>()) {
  const storage = {
    read: (key: string) => saved.get(key),
    write: (key: string, value: boolean | string) => void saved.set(key, value),
  };
  const open = () => createTimeLimitStats(storage).getState();
  return { saved, open };
}

describe("the best 2-minute game", () => {
  it("is a cleared one, then the fastest, then the one with the most cards", () => {
    const fromBestToWorst = [cleared(60_000), cleared(60_001), cards(51), cards(3), cards(1)];
    fromBestToWorst.forEach((better, index) => {
      expect(isBetter(better, null)).toBe(true);
      expect(isBetter(better, better)).toBe(false);
      for (const worse of fromBestToWorst.slice(index + 1)) {
        expect(isBetter(better, worse)).toBe(true);
        expect(isBetter(worse, better)).toBe(false);
      }
    });
  });

  it("is never one without a card", () => {
    const { saved, open } = setup();
    expect(open().record(cards(0))).toBe(false);
    expect(saved.size).toBe(0);
  });

  it("stays after a restart, and only a better game replaces it", () => {
    const { open } = setup();
    expect(open().record(cards(12))).toBe(true);
    expect(open().best).toEqual(cards(12));
    expect(open().record(cards(11))).toBe(false);
    expect(open().best).toEqual(cards(12));
    expect(open().record(cleared(99_500))).toBe(true);
    expect(open().record(cards(40))).toBe(false);
    expect(open().best).toEqual(cleared(99_500));
  });

  it("does not touch the solo stats", () => {
    const { saved, open } = setup();
    open().record(cleared(5));
    expect([...saved.keys()]).toEqual([KEY]);
  });

  it("starts empty when the saved result is damaged, and works without storage", () => {
    for (const damaged of [
      "{",
      "null",
      "[]",
      7,
      '{"cleared":true}',
      '{"cleared":false,"cards":52}',
      '{"cleared":false,"cards":"9"}',
      '{"cards":9}',
    ]) {
      expect(setup(new Map([[KEY, damaged]])).open().best).toBeNull();
    }
    const broken = () => {
      throw new Error("no storage");
    };
    const store = createTimeLimitStats({ read: broken, write: broken });
    expect(store.getState().record(cards(4))).toBe(true);
    expect(store.getState().best).toEqual(cards(4));
  });
});
