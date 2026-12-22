/**
 * A new player's first match: a race against a ghost, without an account or a server (CLAUDE.md
 * §13). It runs on the phone, so it also works offline and starts at once.
 *
 * PLACEHOLDERS: a ghost should be the replay of a real game a little below the player's level, and
 * those come from the server later. Until then the computer plays it. The time limit and the
 * ghost's speed are not decided either.
 */
import type { Seed } from "@solitaire-clash/shared";
import type { FakeConnectionOptions } from "./fake/fakeTransport.ts";

/** Deals that are known to be solvable: ghostRace.test.ts has the ghost clear every one. */
export const GHOST_RACE_SEEDS: readonly Seed[] = [4, 13, 59, 139, 226, 243, 258, 310].map(
  (number) => number.toString(16).padStart(64, "0"),
);

/** The ghost needs over 7 minutes for a deal, so a new player will probably be ahead in the end. */
const GHOST_MOVE_INTERVAL_MS = 4500;
const TIME_LIMIT_MS = 5 * 60_000;

export function ghostRaceOptions(random: () => number = Math.random): FakeConnectionOptions {
  return {
    server: {
      mode: "casual", // Unrated.
      seed: GHOST_RACE_SEEDS[Math.floor(random() * GHOST_RACE_SEEDS.length)],
      timeLimitMs: TIME_LIMIT_MS,
      matchmakingDelayMs: 0,
      bot: {
        isGhost: true,
        displayName: "Practice ghost",
        moveIntervalMs: GHOST_MOVE_INTERVAL_MS,
        moveJitterMs: 1500,
      },
    },
    link: { latencyMs: 0, jitterMs: 0 },
  };
}
