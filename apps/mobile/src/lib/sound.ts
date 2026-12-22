import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from "expo-audio";
import drop from "../../assets/sounds/drop.wav";
import flip from "../../assets/sounds/flip.wav";
import foundation from "../../assets/sounds/foundation.wav";
import invalid from "../../assets/sounds/invalid.wav";
import pickup from "../../assets/sounds/pickup.wav";
import win from "../../assets/sounds/win.wav";
import type { SoundName } from "./feedbackNames";
import { settingsStore } from "./settingsStorage";
import { createVoicePool, type VoicePool } from "./voicePool";

export type { SoundName } from "./feedbackNames";

// Made by scripts/make-sounds.mjs.
const SOURCES: Record<SoundName, number> = { pickup, drop, flip, invalid, foundation, win };
const VOLUME: Record<SoundName, number> = {
  pickup: 0.5,
  drop: 0.7,
  flip: 0.6,
  invalid: 0.6,
  foundation: 0.7,
  win: 0.8,
};

/**
 * Copies of each sound that can play at the same time. Foundation needs the most: in auto-complete
 * it starts every 95 ms and lasts 0.55 s.
 */
const VOICES: Record<SoundName, number> = {
  pickup: 2,
  drop: 3,
  flip: 3,
  invalid: 2,
  foundation: 7,
  win: 1,
};

let pools: Partial<Record<SoundName, VoicePool>> | null = null;

/**
 * Loads every sound once so playback starts at once. Call early, outside any gesture.
 *
 * Sounds follow the iOS silent switch (`playsInSilentMode: false`): card sounds are UI feedback,
 * not media, so a muted phone stays quiet. They mix with the player's own music.
 */
export function preloadSounds(): void {
  if (pools !== null) return;
  pools = {};
  setAudioModeAsync({ playsInSilentMode: false, interruptionMode: "mixWithOthers" }).catch(
    () => {},
  );
  for (const name of Object.keys(SOURCES) as SoundName[]) {
    const players: AudioPlayer[] = [];
    for (let count = 0; count < VOICES[name]; count++) {
      try {
        players.push(createAudioPlayer(SOURCES[name]));
      } catch {
        // A copy that fails to load is skipped; the game plays on with fewer, or silently.
      }
    }
    const pool = createVoicePool(players, () => Date.now());
    players.forEach((player, index) => {
      player.addListener("playbackStatusUpdate", (status) => {
        if (status.didJustFinish) pool.finished(index);
      });
    });
    pools[name] = pool;
  }
}

/** Plays a sound from the start without waiting for it, unless sound is off. Never throws. */
export function playSound(name: SoundName): void {
  if (!settingsStore.getState().sound) return;
  pools?.[name]?.play(VOLUME[name]);
}
