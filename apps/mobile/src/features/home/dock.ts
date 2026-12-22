/**
 * Where the chips of the dock are, and where they come to rest. A position is an index into the
 * modes, with fractions while the chips move. A distance is a chip's index minus the position.
 * Sizes are for a phone of `DESIGN_WIDTH`. All of it also runs on the UI thread.
 */
export const DESIGN_WIDTH = 393;

/** Of the selected chip, the one beside it, and all others. */
export const CHIP_SIZES = [112, 70, 50] as const;

/** From the middle of the dock to the middle of the chip, by distance. */
const OFFSETS = [0, 108, 178] as const;
/** Between chips that are further away. */
const FAR_STEP = 60;
/** How far a finger drags the chips to get from one to the next. */
export const DRAG_STEP = OFFSETS[1];

/** A flick goes on for this long, in seconds, so a short fast swipe is enough. */
const FLICK_S = 0.15;
/** Past the first and last chip, the chips follow the finger only this much. */
const RESISTANCE = 0.3;

/** Stands above its users: worklets take what they use at the moment they are defined. */
function mix(from: number, to: number, part: number): number {
  "worklet";
  return from + (to - from) * part;
}

export function chipSize(distance: number): number {
  "worklet";
  const far = Math.min(Math.abs(distance), 2);
  return far < 1
    ? mix(CHIP_SIZES[0], CHIP_SIZES[1], far)
    : mix(CHIP_SIZES[1], CHIP_SIZES[2], far - 1);
}

export function chipOffset(distance: number): number {
  "worklet";
  const far = Math.abs(distance);
  const offset =
    far < 1
      ? mix(OFFSETS[0], OFFSETS[1], far)
      : far < 2
        ? mix(OFFSETS[1], OFFSETS[2], far - 1)
        : OFFSETS[2] + (far - 2) * FAR_STEP;
  return distance < 0 ? -offset : offset;
}

/** The position while a finger that started at `start` has moved by `dx`. */
export function dragPosition(start: number, dx: number, count: number): number {
  "worklet";
  const position = start - dx / DRAG_STEP;
  const last = count - 1;
  if (position < 0) return position * RESISTANCE;
  if (position > last) return last + (position - last) * RESISTANCE;
  return position;
}

/** The chip to rest at when the finger lets go with this speed, in points per second. */
export function snapIndex(position: number, velocityX: number, count: number): number {
  "worklet";
  const goal = Math.round(position - (velocityX * FLICK_S) / DRAG_STEP);
  return Math.min(Math.max(goal, 0), count - 1);
}
