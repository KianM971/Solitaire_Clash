import type { Move } from "@solitaire-clash/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectToGhostRace } from "../../net/connect.ts";
import { createMatchClient } from "../match/matchStore.ts";
import { raceHint } from "./raceHint.ts";

const draw: Move = { type: "draw" };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function race() {
  const { transport, dev } = connectToGhostRace();
  const client = createMatchClient(transport, { log: () => {} });
  client.findMatch({ mode: "casual" });
  vi.advanceTimersByTime(3500);
  return { client, dev, hint: () => raceHint(client.store.getState()) };
}

it("explains the race, then the bar, then the time limit, then nothing", () => {
  const { client, hint } = race();
  const hints = [hint()];
  for (let move = 0; move < 15; move++) {
    expect(client.play(draw)).toBe("applied");
    vi.advanceTimersByTime(10);
    if (hint() !== hints.at(-1)) hints.push(hint());
  }
  expect(hints).toEqual([
    expect.stringContaining("before the ghost"),
    expect.stringContaining("orange bar"),
    expect.stringContaining("time runs out"),
    null,
  ]);
  client.leave();
});

it("makes room for the match's own notices", () => {
  const { client, dev, hint } = race();
  expect(hint()).not.toBeNull();
  dev?.clearOpponent(20_000);
  vi.advanceTimersByTime(10);
  expect(client.store.getState().phase).toBe("playing");
  expect(hint()).toBeNull();
  client.leave();
});

it("ends after the time limit, with the player's result", () => {
  const { client } = race();
  vi.advanceTimersByTime(5 * 60_000 + 1000);
  const { phase, result, outcome } = client.store.getState();
  expect(phase).toBe("ended");
  // The player did nothing, so the ghost wins, but without coming close to clearing the deal.
  expect(outcome).toBe("loss");
  const ghost = result?.standings.find((entry) => entry.playerId === result.winnerId);
  expect(ghost?.foundationCount).toBeLessThan(26);
  client.leave();
});
