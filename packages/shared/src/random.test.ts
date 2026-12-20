import { describe, expect, test } from "vitest";
import { createRandom, seedFromBytes, shuffle } from "./random.ts";
import { testSeed } from "./test-helpers.ts";

describe("createRandom", () => {
  // Two 64-byte blocks of keystream each, so the block counter is covered too.
  test.each([
    {
      source: "RFC 8439, appendix A.1, vectors 1 and 2",
      seed: "0".repeat(64),
      keystream: [
        "76b8e0ada0f13d90405d6ae55386bd28bdd219b8a08ded1aa836efcc8b770dc7",
        "da41597c5157488d7724e03fb8d84a376a43b8f41518a11cc387b669b2ee6586",
        "9f07e7be5551387a98ba977c732d080dcb0f29a048e3656912c6533e32ee7aed",
        "29b721769ce64e43d57133b074d839d531ed1f28510afb45ace10a1f4b794d6f",
      ],
    },
    {
      source: "OpenSSL",
      seed: "0b30557a9fc4e90e33587da2c7ec11365b80a5caef14395e83a8cdf2173c6186",
      keystream: [
        "ca8348f60d11e1c03bf26a9f9ad08d890e1610ec83a938bc446579d4a0daf482",
        "edf28be06e6e8a10fed8772883a4b6729eed2372f752a207a7838f611804a74b",
        "a09feda09fd3ea9312f7d400fc538f67432b7538457b59e7bac641da793ce9eb",
        "83f6d08aec1620292845cc90b9fe0c92b333a8cafebe50fd4f1e68bb0812f9d7",
      ],
    },
  ])("gives the ChaCha20 keystream from $source", ({ seed, keystream }) => {
    const random = createRandom(seed);
    const bytes = Array.from({ length: 32 }, () => {
      const word = random();
      return [word, word >>> 8, word >>> 16, word >>> 24].map((byte) => byte & 255);
    }).flat();
    expect(bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("")).toBe(
      keystream.join(""),
    );
  });

  test.each(["", "abc", "g".repeat(64), "A".repeat(64), "0".repeat(63), "0".repeat(65)])(
    "refuses the malformed seed %j",
    (seed) => {
      expect(() => createRandom(seed)).toThrow("seed");
    },
  );
});

describe("seedFromBytes", () => {
  test("keeps leading zeros", () => {
    const bytes = new Uint8Array(32);
    bytes[0] = 1;
    bytes[31] = 255;
    expect(seedFromBytes(bytes)).toBe(`01${"00".repeat(30)}ff`);
  });

  test("refuses too few bytes", () => {
    expect(() => seedFromBytes(new Uint8Array(16))).toThrow("32 bytes");
  });
});

describe("shuffle", () => {
  test("keeps every item and leaves the input alone", () => {
    const items = Array.from({ length: 52 }, (_, index) => index);
    const original = [...items];
    const shuffled = shuffle(items, createRandom(testSeed(1)));
    expect(items).toEqual(original);
    expect(shuffled).not.toEqual(original);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(original);
  });

  test("redraws numbers that would make some items more likely", () => {
    // 2^32 - 1 falls in the unfair tail for 3 items, so it must be skipped.
    const numbers = [2 ** 32 - 1, 0, 1];
    expect(shuffle(["a", "b", "c"], () => numbers.shift() ?? 0)).toEqual(["c", "b", "a"]);
    expect(numbers).toEqual([]);
  });

  test("puts every item in every place about equally often", () => {
    const random = createRandom(testSeed(7));
    const rounds = 12_000;
    const counts = Array<number>(36).fill(0);
    for (let round = 0; round < rounds; round++) {
      shuffle([0, 1, 2, 3, 4, 5], random).forEach((item, place) => {
        counts[item * 6 + place] = (counts[item * 6 + place] ?? 0) + 1;
      });
    }
    for (const count of counts) expect(Math.abs(count - rounds / 6)).toBeLessThan(250);
  });
});
