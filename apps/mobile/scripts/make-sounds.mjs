/**
 * Makes the app's sounds: `node scripts/make-sounds.mjs` in apps/mobile. They are computed here, so
 * there is no licence to follow. Always gives the same files. To use a recording instead, replace
 * the file in assets/sounds and delete its entry below.
 */
import { writeFileSync } from "node:fs";

const RATE = 44_100;
/** Loudest point of each file. How loud it plays is set in src/lib/sound.ts. */
const PEAK = 0.45;

/** Repeatable noise between -1 and 1. */
function noise(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 31 - 1;
  };
}

/** Adds noise around a frequency, like paper or card stock. `sweep` moves the frequency. */
function brush(out, { at = 0, length, from, sweep = 1, width, attack, fade, gain, seed }) {
  const next = noise(seed);
  let low = 0;
  let band = 0;
  for (let i = 0; i < length * RATE; i++) {
    const time = i / RATE;
    const frequency = from * sweep ** (time / length);
    const f = 2 * Math.sin((Math.PI * frequency) / (RATE * 2));
    // Two steps per sample keep the filter stable at high frequencies.
    const input = next();
    for (let step = 0; step < 2; step++) {
      low += f * band;
      band += f * (input - low - width * band);
    }
    const index = Math.round(at * RATE) + i;
    if (index < out.length) {
      out[index] += band * gain * Math.min(1, time / attack) * Math.exp(-time / fade);
    }
  }
}

/** Adds a tone that dies away. `partials` are [multiple of the frequency, loudness, fade]. */
function strike(out, { at = 0, frequency, bend = 1, partials, gain, attack = 0.002 }) {
  for (const [multiple, loudness, fade] of partials) {
    let phase = 0;
    for (let i = Math.round(at * RATE); i < out.length; i++) {
      const time = i / RATE - at;
      const pitch = frequency * multiple * (1 + (bend - 1) * Math.exp(-time / 0.012));
      phase += (2 * Math.PI * pitch) / RATE;
      out[i] +=
        Math.sin(phase) * loudness * gain * Math.min(1, time / attack) * Math.exp(-time / fade);
    }
  }
}

/** A soft wooden bar, like a marimba. */
const BAR = [
  [1, 1, 0.22],
  [3.93, 0.28, 0.06],
  [9.2, 0.08, 0.02],
];
/** The same with a longer ring. */
const BELL = [
  [1, 1, 0.42],
  [2, 0.22, 0.25],
  [3.93, 0.2, 0.09],
  [9.2, 0.05, 0.025],
];
/** A finger or a card on a table. Not below 300 Hz: phone speakers hardly play that. */
const TAP = [
  [1, 1, 0.022],
  [1.9, 0.35, 0.012],
];

const SOUNDS = {
  /** A card slides off the pile. */
  pickup: [
    0.09,
    (out) =>
      brush(out, {
        length: 0.08,
        from: 1800,
        sweep: 1.5,
        width: 0.9,
        attack: 0.012,
        fade: 0.025,
        gain: 0.5,
        seed: 1,
      }),
  ],
  /** A card lands: a dull tap and a little paper. */
  drop: [
    0.13,
    (out) => {
      strike(out, { frequency: 380, bend: 1.5, partials: TAP, gain: 1 });
      brush(out, {
        length: 0.06,
        from: 1900,
        sweep: 0.6,
        width: 1.1,
        attack: 0.001,
        fade: 0.012,
        gain: 0.45,
        seed: 2,
      });
    },
  ],
  /** A card turns over: it lifts, then snaps flat. */
  flip: [
    0.14,
    (out) => {
      brush(out, {
        length: 0.05,
        from: 2200,
        sweep: 2,
        width: 0.8,
        attack: 0.015,
        fade: 0.03,
        gain: 0.3,
        seed: 3,
      });
      brush(out, {
        at: 0.045,
        length: 0.06,
        from: 3600,
        sweep: 0.6,
        width: 0.9,
        attack: 0.001,
        fade: 0.01,
        gain: 0.7,
        seed: 4,
      });
      strike(out, { at: 0.045, frequency: 460, bend: 1.5, partials: TAP, gain: 0.35 });
    },
  ],
  /** Two low, soft knocks: no, but not a buzzer. */
  invalid: [
    0.26,
    (out) => {
      strike(out, {
        frequency: 330,
        partials: [
          [1, 1, 0.04],
          [2, 0.2, 0.02],
        ],
        gain: 1,
        attack: 0.004,
      });
      strike(out, {
        at: 0.1,
        frequency: 262,
        partials: [
          [1, 1, 0.05],
          [2, 0.2, 0.02],
        ],
        gain: 0.9,
        attack: 0.004,
      });
    },
  ],
  /** One bright note over the landing card. */
  foundation: [
    0.55,
    (out) => {
      strike(out, { frequency: 380, bend: 1.5, partials: TAP, gain: 0.4 });
      strike(out, { frequency: 783.99, partials: BAR, gain: 0.7 });
      strike(out, { at: 0.045, frequency: 1174.66, partials: BAR, gain: 0.45 });
    },
  ],
  /** Up a G major chord, and the last note rings. */
  win: [
    1.7,
    (out) => {
      for (const [index, frequency] of [392, 493.88, 587.33, 783.99].entries()) {
        strike(out, { at: index * 0.1, frequency, partials: BELL, gain: 0.55 });
      }
      for (const frequency of [987.77, 1174.66, 1567.98]) {
        strike(out, { at: 0.42, frequency, partials: BELL, gain: 0.4 });
      }
    },
  ],
};

function toWav(samples) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // Mono
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((sample, index) => {
    data.writeInt16LE(Math.round(sample * 32_767), 44 + index * 2);
  });
  return data;
}

for (const [name, [length, draw]] of Object.entries(SOUNDS)) {
  const out = new Float64Array(Math.round(length * RATE));
  draw(out);
  const loudest = out.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
  const end = Math.round(0.01 * RATE);
  const samples = Array.from(
    out,
    // The last 10 ms fade to silence, so a file never ends with a click.
    (sample, index) => ((sample * PEAK) / loudest) * Math.min(1, (out.length - 1 - index) / end),
  );
  writeFileSync(new URL(`../assets/sounds/${name}.wav`, import.meta.url), toWav(samples));
}
