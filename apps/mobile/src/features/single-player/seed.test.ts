import { createDeal } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { randomSeed } from "./seed";

describe("randomSeed", () => {
  test("uses the secure random source when there is one", () => {
    const source = {
      getRandomValues: (bytes: Uint8Array) => bytes.fill(0xab),
    };
    expect(randomSeed(source)).toBe("ab".repeat(32));
  });

  test("falls back to Math.random and still makes a valid seed", () => {
    const seed = randomSeed(undefined);
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    expect(createDeal(seed)).toHaveLength(52);
  });
});
