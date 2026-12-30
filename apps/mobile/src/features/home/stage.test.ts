import { describe, expect, it } from "vitest";
import { stageLayout } from "./stage";

describe("Club stage", () => {
  it("matches the prototype at its reference size", () => {
    expect(stageLayout(390, 844, 47, 20)).toMatchObject({
      width: 390,
      height: 762,
      nav: 84,
      header: 52,
      kingScale: 1,
    });
  });

  it.each([
    [320, 568, 20, 0],
    [375, 667, 20, 0],
    [375, 812, 50, 34],
    [390, 844, 47, 34],
    [393, 852, 59, 34],
    [440, 956, 62, 34],
    [768, 1024, 24, 20],
    [1024, 1366, 24, 20],
  ])("keeps the controls clear at %i × %i", (width, height, top, bottom) => {
    const stage = stageLayout(width, height, top, bottom);
    expect(stage.width).toBeLessThanOrEqual(width);
    expect(stage.header).toBeGreaterThanOrEqual(top);
    expect(stage.header + 48).toBeLessThan(stage.inset + 134 * stage.y);
    expect(stage.nav - 60).toBeGreaterThanOrEqual(bottom);
    expect(stage.inset + stage.height).toBeCloseTo(height - stage.nav + 2);
    expect(676 * stage.y + 7).toBeLessThan(stage.height - 26);
    expect(76 * stage.y).toBeGreaterThanOrEqual(44);
  });
});
