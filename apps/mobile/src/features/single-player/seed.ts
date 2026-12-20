import { type Seed, seedFromBytes } from "@solitaire-clash/shared";

interface RandomSource {
  getRandomValues(bytes: Uint8Array): Uint8Array;
}

/**
 * A fresh seed for an offline game. Locally made deals are allowed only offline (CLAUDE.md §14);
 * matches get their deal from the server. Uses the platform's secure random source when the
 * runtime has one and falls back to Math.random, which is good enough for a casual offline deal.
 */
export function randomSeed(random: RandomSource | undefined = platformRandom()): Seed {
  const bytes = new Uint8Array(32);
  if (random !== undefined) {
    random.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return seedFromBytes(bytes);
}

function platformRandom(): RandomSource | undefined {
  const crypto = (globalThis as { crypto?: Partial<RandomSource> }).crypto;
  return typeof crypto?.getRandomValues === "function" ? (crypto as RandomSource) : undefined;
}
