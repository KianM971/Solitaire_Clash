import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from "expo-audio";
import drop from "../../assets/sounds/drop.wav";
import flip from "../../assets/sounds/flip.wav";
import foundation from "../../assets/sounds/foundation.wav";
import invalid from "../../assets/sounds/invalid.wav";
import pickup from "../../assets/sounds/pickup.wav";
import win from "../../assets/sounds/win.wav";
import type { SoundName } from "./feedbackNames";
import { settingsStore } from "./settingsStorage";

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

let players: Partial<Record<SoundName, AudioPlayer>> | null = null;

/**
 * Loads every sound once so playback starts at once. Call early, outside any gesture.
 *
 * Sounds follow the iOS silent switch (`playsInSilentMode: false`): card sounds are UI feedback,
 * not media, so a muted phone stays quiet. They mix with the player's own music.
 */
export function preloadSounds(): void {
  if (players !== null) return;
  players = {};
  setAudioModeAsync({ playsInSilentMode: false, interruptionMode: "mixWithOthers" }).catch(
    () => {},
  );
  for (const name of Object.keys(SOURCES) as SoundName[]) {
    try {
      const player = createAudioPlayer(SOURCES[name]);
      player.volume = VOLUME[name];
      players[name] = player;
    } catch {
      // A sound that fails to load is skipped; the game plays on silently.
    }
  }
}

/** Plays a sound from the start without waiting for it, unless sound is off. Never throws. */
export function playSound(name: SoundName): void {
  if (!settingsStore.getState().sound) return;
  const player = players?.[name];
  if (player === undefined) return;
  try {
    player.seekTo(0).catch(() => {});
    player.play();
  } catch {
    // Audio is a nice-to-have: ignore playback errors.
  }
}
