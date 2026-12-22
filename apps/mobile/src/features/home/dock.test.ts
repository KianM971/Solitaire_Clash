import { describe, expect, it } from "vitest";
import { chipOffset, chipSize, DRAG_STEP, dragPosition, snapIndex } from "./dock.ts";

const COUNT = 4;

describe("the row of chips", () => {
  it("has the large chip in the middle and smaller ones to both sides", () => {
    expect([0, 1, 2, 3].map(chipSize)).toEqual([112, 70, 50, 50]);
    expect([0, -1, -2, -3].map(chipSize)).toEqual([112, 70, 50, 50]);
    expect(chipOffset(0)).toBeCloseTo(0);
    expect(chipOffset(-1)).toBe(-chipOffset(1));
  });

  it("never lets two chips touch, also halfway between two modes", () => {
    for (let position = 0; position <= COUNT - 1; position += 0.05) {
      for (let index = 1; index < COUNT; index++) {
        const [left, right] = [index - 1 - position, index - position];
        const apart = chipOffset(right) - chipOffset(left);
        expect(apart).toBeGreaterThan((chipSize(left) + chipSize(right)) / 2);
      }
    }
  });
});

describe("dragPosition", () => {
  it("moves one mode on for each step to the left", () => {
    expect(dragPosition(1, 0, COUNT)).toBe(1);
    expect(dragPosition(1, -DRAG_STEP, COUNT)).toBe(2);
    expect(dragPosition(1, DRAG_STEP, COUNT)).toBe(0);
  });

  it("gives way only a little past the ends", () => {
    const before = dragPosition(0, DRAG_STEP, COUNT);
    const after = dragPosition(3, -DRAG_STEP, COUNT);
    expect(before).toBeLessThan(0);
    expect(before).toBeGreaterThan(-0.5);
    expect(after).toBeGreaterThan(3);
    expect(after).toBeLessThan(3.5);
  });
});

describe("snapIndex", () => {
  it("rests at the nearest chip after a slow drag", () => {
    expect(snapIndex(1.4, 0, COUNT)).toBe(1);
    expect(snapIndex(1.6, 0, COUNT)).toBe(2);
  });

  it("goes on in the direction of a flick", () => {
    expect(snapIndex(1.2, -600, COUNT)).toBe(2);
    expect(snapIndex(0.8, 600, COUNT)).toBe(0);
  });

  it("always rests at a chip that exists", () => {
    expect(snapIndex(-0.3, 5000, COUNT)).toBe(0);
    expect(snapIndex(3.3, -5000, COUNT)).toBe(3);
  });
});
