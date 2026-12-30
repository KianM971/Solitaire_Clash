import { COSMETICS, type CosmeticSlot, DEFAULT_COSMETICS } from "@solitaire-clash/shared";
import { describe, expect, test } from "vitest";
import { BACK_LOOKS, backLook, FACE_LOOKS, faceLook, TABLE_LOOKS, tableLook } from "./looks.ts";

const LOOKS: Record<CosmeticSlot, Readonly<Record<string, unknown>>> = {
  cardFace: FACE_LOOKS,
  cardBack: BACK_LOOKS,
  table: TABLE_LOOKS,
};
const LOOK_OF: Record<CosmeticSlot, (itemId: string) => unknown> = {
  cardFace: faceLook,
  cardBack: backLook,
  table: tableLook,
};
const SLOTS = Object.keys(LOOKS) as CosmeticSlot[];

describe("looks", () => {
  test.each(SLOTS)("every %s of the contract has its own look, and there are no others", (slot) => {
    const itemIds = COSMETICS.filter((item) => item.slot === slot).map((item) => item.itemId);
    expect(Object.keys(LOOKS[slot]).sort()).toEqual(itemIds.sort());
    for (const itemId of itemIds) expect(LOOK_OF[slot](itemId)).toBe(LOOKS[slot][itemId]);
  });

  test.each(SLOTS)("an unknown %s looks like the default", (slot) => {
    expect(LOOK_OF[slot]("from.a-newer-server")).toBe(LOOKS[slot][DEFAULT_COSMETICS[slot]]);
  });
});

/** The backs of the SoliClash design. They have no grey pictures yet. */
const WITHOUT_GREY = ["back.candy", "back.midnight", "back.sakura", "back.winter", "back.pirate"];

test("every back has a picture of its own", () => {
  const pictures = Object.values(BACK_LOOKS).map(({ image }) => image);
  expect(new Set(pictures).size).toBe(pictures.length);
});

test("every older back that is for sale has a grey picture of its own", () => {
  const forSale = COSMETICS.filter(
    ({ itemId, slot, isDefault }) =>
      slot === "cardBack" && !isDefault && !WITHOUT_GREY.includes(itemId),
  );
  const pictures = forSale.map(({ itemId }) => BACK_LOOKS[itemId]?.lockedImage);
  expect(pictures).not.toContain(undefined);
  expect(new Set(pictures).size).toBe(forSale.length);
});

describe("contrast", () => {
  test.each(Object.entries(FACE_LOOKS))("ranks and suits are readable on %s", (_, look) => {
    expect(contrast(look.red, look.paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(look.black, look.paper)).toBeGreaterThanOrEqual(4.5);
    // Besides the shape: the red suits must not pass for the black ones.
    expect(contrast(look.red, look.black)).toBeGreaterThanOrEqual(2.5);
  });

  test.each(Object.entries(TABLE_LOOKS))("empty piles stand out on %s", (_, look) => {
    expect(contrast(look.slot, look.color)).toBeGreaterThanOrEqual(3);
  });
});

/** The contrast of two `#RRGGBB` colors, as in WCAG: from 1 to 21. */
function contrast(a: string, b: string): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function luminance(color: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(color.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
