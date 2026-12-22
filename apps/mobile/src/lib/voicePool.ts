/**
 * Several copies ("voices") of one sound, so it can play again while it is still playing. Pure, so
 * it can be tested: the audio players are passed in (see sound.ts).
 *
 * Why: with one player per sound, a quick second tap called `play()` while the player still stood
 * at the end of the last playback, before `seekTo(0)` was done. That tap stayed silent, so sounds
 * came only every other time. And auto-complete restarted the same player every 95 ms, cutting the
 * sound off again and again, which sounded jagged.
 */

/** The part of expo-audio's `AudioPlayer` used here. */
export interface Voice {
  volume: number;
  play(): void;
  pause(): void;
  seekTo(seconds: number): Promise<void>;
}

export interface VoicePool {
  /** Starts the sound at once on a voice that stands at the start. Never throws. */
  play(volume: number): void;
  /** Call when a voice played to its end, so it is rewound and ready for the next time. */
  finished(index: number): void;
}

type VoiceState = "ready" | "playing" | "rewinding";

/** A start this soon after the last one is part of a burst, such as auto-complete. */
const BURST_MS = 150;
/** Softer in a burst, so many copies on top of each other do not get harsh. */
const BURST_VOLUME = 0.6;
/** A voice that played this long surely ended, even if no "finished" event came. */
const SURELY_ENDED_MS = 3_000;

export function createVoicePool(voices: readonly Voice[], now: () => number): VoicePool {
  const states: VoiceState[] = voices.map(() => "ready");
  const startedAt: number[] = voices.map(() => Number.NEGATIVE_INFINITY);
  let lastStart = Number.NEGATIVE_INFINITY;

  const rewind = (index: number, then: () => void) => {
    states[index] = "rewinding";
    voices[index]
      ?.seekTo(0)
      .then(then)
      .catch(() => {
        states[index] = "ready";
      });
  };

  const start = (index: number, volume: number) => {
    const voice = voices[index];
    if (voice === undefined) return;
    try {
      voice.volume = volume;
      voice.play();
      states[index] = "playing";
      startedAt[index] = now();
    } catch {
      states[index] = "ready";
    }
  };

  return {
    play(baseVolume) {
      const time = now();
      const volume = time - lastStart < BURST_MS ? baseVolume * BURST_VOLUME : baseVolume;
      lastStart = time;

      const ready = states.indexOf("ready");
      if (ready !== -1) {
        start(ready, volume);
        return;
      }
      // All are busy: take the one that started first, and start it again from the beginning.
      let oldest = -1;
      states.forEach((state, index) => {
        if (state !== "playing") return;
        if (oldest === -1 || (startedAt[index] ?? 0) < (startedAt[oldest] ?? 0)) oldest = index;
      });
      if (oldest === -1) return; // All are rewinding: skipping one sound is better than a delay.
      if (time - (startedAt[oldest] ?? 0) < SURELY_ENDED_MS) {
        try {
          voices[oldest]?.pause();
        } catch {
          // Rewinding below still works.
        }
      }
      rewind(oldest, () => start(oldest, volume));
    },

    finished(index) {
      if (states[index] !== "playing") return;
      rewind(index, () => {
        states[index] = "ready";
      });
    },
  };
}
