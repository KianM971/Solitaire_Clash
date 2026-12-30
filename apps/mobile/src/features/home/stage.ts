/**
 * The prototype is 390 × 844. The artwork extends two points behind the navigation.
 * Keep the curtain below the camera and the labels above the home indicator.
 * Shorter phones compress the scenery, but the kings keep their own proportions.
 */
export function stageLayout(width: number, height: number, top: number, bottom: number) {
  const nav = Math.max(84, 62 + bottom);
  const available = height - nav + 2;
  const stageWidth = Math.min(width, available * 0.66);
  const x = stageWidth / 390;
  const inset = Math.max(0, top + 4 - (52 * available) / 762);
  const y = (available - inset) / 762;
  return {
    width: stageWidth,
    height: available - inset,
    inset,
    nav,
    x,
    y,
    kingScale: Math.min(x, y),
    header: Math.max(top + 4, inset + 52 * y),
  };
}

export type StageLayout = ReturnType<typeof stageLayout>;
