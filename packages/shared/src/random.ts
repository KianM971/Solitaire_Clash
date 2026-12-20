/**
 * Seeded random numbers: the ChaCha20 keystream (RFC 8439) with the seed as key.
 *
 * A small seed or a simple generator would be unsafe here. This code ships in the app, so a
 * cheater could search for the seed that matches their visible cards and read the whole deal.
 */

/** 32 random bytes as 64 lowercase hex characters. Secret: never send one to a client in a match. */
export type Seed = string;

const SEED_PATTERN = /^[0-9a-f]{64}$/;

/** Turns 32 bytes from a secure random source into a seed. */
export function seedFromBytes(bytes: Uint8Array): Seed {
  if (bytes.length !== 32) throw new Error("A seed needs exactly 32 bytes");
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Returns a function that gives the next unsigned 32-bit number for this seed. */
export function createRandom(seed: Seed): () => number {
  if (!SEED_PATTERN.test(seed)) throw new Error("A seed must be 64 lowercase hex characters");

  const input = new Uint32Array(16);
  input.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]);
  for (let word = 0; word < 8; word++) {
    const hex = seed.slice(word * 8, word * 8 + 8);
    const littleEndian = hex.slice(6) + hex.slice(4, 6) + hex.slice(2, 4) + hex.slice(0, 2);
    input[4 + word] = Number.parseInt(littleEndian, 16);
  }

  let block = chachaBlock(input);
  let position = 0;
  return () => {
    if (position === block.length) {
      input[12] = at(input, 12) + 1;
      block = chachaBlock(input);
      position = 0;
    }
    return at(block, position++);
  };
}

/** A copy of `items` in random order (Fisher-Yates). Changing this changes every deal. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let last = result.length - 1; last > 0; last--) {
    const pick = randomBelow(last + 1, random);
    const swapped = result[last] as T;
    result[last] = result[pick] as T;
    result[pick] = swapped;
  }
  return result;
}

/** An unbiased integer from 0 up to, but not including, `limit`. */
function randomBelow(limit: number, random: () => number): number {
  const fair = 2 ** 32 - (2 ** 32 % limit);
  let value = random();
  while (value >= fair) value = random();
  return value % limit;
}

function chachaBlock(input: Uint32Array): Uint32Array {
  const state = input.slice();
  for (let round = 0; round < 10; round++) {
    quarterRound(state, 0, 4, 8, 12);
    quarterRound(state, 1, 5, 9, 13);
    quarterRound(state, 2, 6, 10, 14);
    quarterRound(state, 3, 7, 11, 15);
    quarterRound(state, 0, 5, 10, 15);
    quarterRound(state, 1, 6, 11, 12);
    quarterRound(state, 2, 7, 8, 13);
    quarterRound(state, 3, 4, 9, 14);
  }
  return state.map((word, index) => word + at(input, index));
}

function quarterRound(state: Uint32Array, a: number, b: number, c: number, d: number): void {
  addThenRotate(state, a, b, d, 16);
  addThenRotate(state, c, d, b, 12);
  addThenRotate(state, a, b, d, 8);
  addThenRotate(state, c, d, b, 7);
}

/** target += source; mixed = (mixed ^ target) rotated left by `bits`. */
function addThenRotate(
  state: Uint32Array,
  target: number,
  source: number,
  mixed: number,
  bits: number,
): void {
  state[target] = at(state, target) + at(state, source);
  const value = at(state, mixed) ^ at(state, target);
  state[mixed] = (value << bits) | (value >>> (32 - bits));
}

function at(words: Uint32Array, index: number): number {
  return words[index] as number;
}
