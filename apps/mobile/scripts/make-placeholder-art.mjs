/**
 * Makes the placeholder card backs: `node scripts/make-placeholder-art.mjs` in apps/mobile. They are
 * drawn here, so there is no licence to follow. Always gives the same files. To use final art
 * instead, replace the three files in assets/cosmetics (and the three `.locked` ones, which are the
 * same in grey) and delete the entry below.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

/**
 * One card in drawing units. The same shape as on the board: `CARD_RATIO` in features/board/layout.ts
 * and the corner of `cardRadius` there. On a phone a card is about 50 points wide, so 2 units are
 * one point: nothing thinner than half a point survives.
 */
const WIDTH = 100;
const HEIGHT = 142;
const CORNER = 9;
/** Samples per pixel and direction, for smooth edges. */
const SAMPLES = 5;

const BRASS = [0xc9, 0xa2, 0x4b];
const BURGUNDY = [0x5a, 0x14, 0x20];
const FELT = [0x0e, 0x3b, 0x2e];
const DEEP_FELT = [0x08, 0x24, 0x1c];
const IVORY = [0xf3, 0xeb, 0xd8];
const LACQUER = [0x0b, 0x0b, 0x0d];
/** `lockedArt` and `lockedGlyph` in src/ui/theme.ts. */
const LOCKED_DARK = [0x38, 0x38, 0x3a];
const LOCKED_LIGHT = [0x64, 0x64, 0x66];

const mix = (from, to, amount) => from.map((value, i) => value + (to[i] - value) * amount);
const within = (value, from, to) => value >= from && value < to;
/** How far `value` is from the nearest whole number. */
const offWhole = (value) => Math.abs(value - Math.round(value));

/**
 * How deep a point lies inside the card's outline. `x` and `y` count from the middle of the card.
 * Negative outside.
 */
function depth(x, y) {
  const dx = Math.abs(x) - (WIDTH / 2 - CORNER);
  const dy = Math.abs(y) - (HEIGHT / 2 - CORNER);
  return CORNER - Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - Math.min(Math.max(dx, dy), 0);
}

/** Size of a diamond around the middle that touches the point: 1 on the outline of a `w` by `h` one. */
const diamond = (x, y, w, h) => Math.abs(x) / w + Math.abs(y) / h;

/**
 * Each design gives the color at a point, from `x`, `y` (0, 0 is the middle of the card) and `d`,
 * the depth from the edge. All have a line on the very edge: in a column only the top strip of a
 * card shows, and that line keeps the cards apart.
 */
const BACKS = {
  /** Black, a double border and a diamond lattice. */
  "back.brass": (x, y, d) => {
    if (d < 1.5) return mix(LACQUER, BRASS, 0.6);
    if (within(d, 4, 6) || within(d, 7.5, 8.5)) return BRASS;
    if (d < 8.5) return LACQUER;
    const middle = diamond(x, y, 41.5 / 3, 62.5 / 3);
    if (middle < 0.42) return BRASS;
    if (middle < 0.72) return LACQUER;
    if (middle < 0.86) return BRASS;
    if (middle < 1) return LACQUER;
    // The lattice meets the border exactly on its crossings: 41.5 by 62.5 is the area inside it.
    const a = (x / 41.5 + y / 62.5) * 3;
    const b = (x / 41.5 - y / 62.5) * 3;
    if (Math.min(offWhole(a), offWhole(b)) < 0.055) return mix(LACQUER, BRASS, 0.8);
    if (Math.max(offWhole(a - 0.5), offWhole(b - 0.5)) < 0.1) return BRASS;
    return LACQUER;
  },

  /** Burgundy, with two open fans in the middle and a quarter fan in each corner. */
  "back.burgundy": (x, y, d) => {
    if (d < 1.5) return mix(BURGUNDY, BRASS, 0.75);
    if (within(d, 4.5, 6.2)) return BRASS;
    if (d < 6.2) return BURGUNDY;
    const cornerRadius = Math.hypot(WIDTH / 2 - 6.2 - Math.abs(x), HEIGHT / 2 - 6.2 - Math.abs(y));
    if (within(cornerRadius, 15, 16.4) || within(cornerRadius, 10, 11.2) || cornerRadius < 6) {
      return BRASS;
    }
    if (diamond(x, y, 5, 7) < 1) return BRASS;
    const radius = Math.hypot(x, y);
    const angle = (Math.atan2(Math.abs(x), Math.abs(y)) * 180) / Math.PI;
    const blade = angle / 13 + 0.5;
    const open = angle < 13 * 4.5;
    // The outer edge of the fan is a row of small arcs, one per blade.
    const edge = 43 + 3.6 * Math.sqrt(Math.max(0, 1 - (offWhole(blade - 0.5) * 2) ** 2));
    if (open && within(radius, 11.8, edge)) {
      if (radius > edge - 1.6 || within(radius, 34, 35.5)) return BRASS;
      const toRib = offWhole(blade) * 13 * (Math.PI / 180) * radius;
      if (toRib < 0.6) return BRASS;
      if (radius > 35.5) return mix(BURGUNDY, BRASS, 0.28);
    }
    if (Math.abs(radius - 11.8) < 0.8) return BRASS;
    return BURGUNDY;
  },

  /** Deep green, with thin rays from a small sun. */
  "back.felt": (x, y, d) => {
    if (d < 1.5) return mix(FELT, BRASS, 0.7);
    if (within(d, 4.5, 6.2)) return BRASS;
    if (d < 6.2) return FELT;
    const radius = Math.hypot(x, y);
    if (diamond(x, y, 6, 8.5) < 1) return BRASS;
    if (radius < 12) return FELT;
    if (radius < 13.6) return BRASS;
    const turn = (Math.atan2(y, x) / (2 * Math.PI)) * 24;
    const long = (offWhole(turn) * 2 * Math.PI * radius) / 24;
    const short = (offWhole(turn - 0.5) * 2 * Math.PI * radius) / 24;
    if (radius > 17 && d > 9 && long < 0.75) return BRASS;
    if (within(radius, 17, 34) && short < 0.6) return BRASS;
    if (Math.hypot(short, radius - 37.5) < 1.3) return BRASS;
    return DEEP_FELT;
  },

  /** Ivory, with burgundy stripes and a plain diamond in the middle. */
  "back.ivory": (x, y, d) => {
    if (d < 1.5) return mix(IVORY, BURGUNDY, 0.7);
    if (d < 5) return IVORY;
    if (d < 6.6) return BURGUNDY;
    if (d < 8.6) return IVORY;
    const middle = diamond(x, y, 19, 27);
    if (middle < 0.4) return BURGUNDY;
    if (middle < 0.78) return IVORY;
    if (middle < 0.88) return BURGUNDY;
    if (middle < 1) return IVORY;
    // Half a turn gives the same picture again: the middle stripe runs through the middle.
    const stripe = offWhole((x + y) / 11);
    return stripe < 0.23 ? BURGUNDY : IVORY;
  },
};

/** Everyone has this one, so it is never shown as locked. */
const DEFAULT_BACK = "back.brass";

/** The same design in the two greys of a locked item: its darkest color and its brightest. */
function inGrey(design) {
  const brightness = ([red, green, blue]) => 0.3 * red + 0.59 * green + 0.11 * blue;
  let darkest = 255;
  let brightest = 0;
  for (let x = -WIDTH / 2; x < WIDTH / 2; x++) {
    for (let y = -HEIGHT / 2; y < HEIGHT / 2; y++) {
      const d = depth(x, y);
      if (d < 0) continue;
      const value = brightness(design(x, y, d));
      darkest = Math.min(darkest, value);
      brightest = Math.max(brightest, value);
    }
  }
  return (x, y, d) => {
    const part = (brightness(design(x, y, d)) - darkest) / (brightest - darkest);
    return mix(LOCKED_DARK, LOCKED_LIGHT, Math.min(1, Math.max(0, part)));
  };
}

function draw(design, scale) {
  const width = WIDTH * scale;
  const height = HEIGHT * scale;
  // One byte in front of each row: PNG filter 0, none.
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const sum = [0, 0, 0];
      let inside = 0;
      for (let sample = 0; sample < SAMPLES ** 2; sample++) {
        const x = (column + ((sample % SAMPLES) + 0.5) / SAMPLES) / scale - WIDTH / 2;
        const y = (row + (Math.floor(sample / SAMPLES) + 0.5) / SAMPLES) / scale - HEIGHT / 2;
        const d = depth(x, y);
        if (d < 0) continue;
        inside++;
        design(x, y, d).forEach((value, i) => {
          sum[i] += value;
        });
      }
      if (inside === 0) continue;
      const at = row * (width * 4 + 1) + 1 + column * 4;
      rows.set(
        sum.map((value) => Math.round(value / inside)),
        at,
      );
      rows[at + 3] = Math.round((255 * inside) / SAMPLES ** 2);
    }
  }
  return toPng(width, height, rows);
}

function chunk(name, content) {
  const data = Buffer.alloc(content.length + 12);
  data.writeUInt32BE(content.length, 0);
  data.write(name, 4);
  content.copy(data, 8);
  data.writeUInt32BE(crc32(data.subarray(4, -4)), content.length + 8);
  return data;
}

function toPng(width, height, rows) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8); // 8 bits per channel, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const folder = new URL("../assets/cosmetics/", import.meta.url);
mkdirSync(folder, { recursive: true });
const save = (name, design) => {
  for (const scale of [1, 2, 3]) {
    const file = scale === 1 ? `${name}.png` : `${name}@${scale}x.png`;
    writeFileSync(new URL(file, folder), draw(design, scale));
  }
};
for (const [itemId, design] of Object.entries(BACKS)) {
  save(itemId, design);
  if (itemId !== DEFAULT_BACK) save(`${itemId}.locked`, inGrey(design));
}
