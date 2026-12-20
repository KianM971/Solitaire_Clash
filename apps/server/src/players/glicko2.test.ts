import { describe, expect, test } from "vitest";
import { GLICKO2_START, type Glicko2Rating, type Score, updateRating } from "./glicko2.ts";

const rated = (rating: number, deviation: number): Glicko2Rating => ({
  rating,
  deviation,
  volatility: 0.06,
});

const playOnce = (player: Glicko2Rating, opponent: Glicko2Rating, score: Score) =>
  updateRating(player, [{ opponent, score }]);

test("matches the worked example in Glickman's paper", () => {
  const result = updateRating(
    rated(1500, 200),
    [
      { opponent: rated(1400, 30), score: 1 },
      { opponent: rated(1550, 100), score: 0 },
      { opponent: rated(1700, 300), score: 0 },
    ],
    0.5,
  );
  // The paper rounds its steps on the way, so the last digit of its rating is one off.
  expect(Math.abs(result.rating - 1464.06)).toBeLessThan(0.011);
  expect(result.deviation).toBeCloseTo(151.52, 2);
  // The paper cuts its volatility off at 0.05999. Its step before that, ln(σ²), is more precise.
  expect(Math.log(result.volatility ** 2)).toBeCloseTo(-5.62696, 5);
});

test("new players start with the paper's values", () => {
  expect(GLICKO2_START).toEqual({ rating: 1500, deviation: 350, volatility: 0.06 });
});

describe("a single match", () => {
  test("between equal players, win and loss mirror each other and a draw changes nothing", () => {
    const player = rated(1500, 100);
    const win = playOnce(player, player, 1);
    const draw = playOnce(player, player, 0.5);
    const loss = playOnce(player, player, 0);
    expect(win.rating).toBeGreaterThan(1500);
    expect(win.rating - 1500).toBeCloseTo(1500 - loss.rating, 9);
    expect(draw.rating).toBe(1500);
    expect(draw.deviation).toBeLessThan(100);
  });

  test("a draw moves two unequal players towards each other", () => {
    const strong = rated(1700, 80);
    const weak = rated(1400, 80);
    expect(playOnce(strong, weak, 0.5).rating).toBeLessThan(1700);
    expect(playOnce(weak, strong, 0.5).rating).toBeGreaterThan(1400);
  });

  test("an uncertain rating moves further than a settled one", () => {
    const opponent = rated(1500, 50);
    const unsure = playOnce(rated(1500, 350), opponent, 1);
    const settled = playOnce(rated(1500, 50), opponent, 1);
    expect(unsure.rating).toBeGreaterThan(settled.rating);
  });

  test("a huge upset raises the volatility, an expected result lowers it", () => {
    const player = rated(1500, 30);
    expect(playOnce(player, rated(2500, 30), 1).volatility).toBeGreaterThan(0.06);
    expect(playOnce(player, rated(500, 30), 1).volatility).toBeLessThan(0.06);
  });

  test("gives usable numbers for every combination of ratings", () => {
    const players = [100, 800, 1500, 2200, 3500].flatMap((rating) =>
      [10, 60, 350].map((deviation) => rated(rating, deviation)),
    );
    for (const player of players) {
      for (const opponent of players) {
        const loss = playOnce(player, opponent, 0);
        const draw = playOnce(player, opponent, 0.5);
        const win = playOnce(player, opponent, 1);
        expect(loss.rating).toBeLessThan(draw.rating);
        expect(draw.rating).toBeLessThan(win.rating);
        for (const result of [loss, draw, win]) {
          expect(Number.isFinite(result.rating)).toBe(true);
          expect(result.deviation).toBeGreaterThan(0);
          expect(result.deviation).toBeLessThan(351);
          expect(result.volatility).toBeGreaterThan(0);
          expect(result.volatility).toBeLessThan(1);
        }
      }
    }
  });
});
