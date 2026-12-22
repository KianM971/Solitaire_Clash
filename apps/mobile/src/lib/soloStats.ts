/** Results of the solo games on this phone. Pure, like settings.ts. Matches are not in here. */
import { createStore, type StoreApi } from "zustand/vanilla";
import type { SettingsStorage } from "./settings";

const KEY = "solitaireclash.soloStats";

export interface SoloStats {
  /** Finished games: cleared or given up. */
  readonly played: number;
  readonly won: number;
  /** Null before the first win. */
  readonly fastestWinMs: number | null;
  /** Wins in a row, up to now. */
  readonly streak: number;
  readonly bestStreak: number;
  /** A game has started and is neither cleared nor given up. */
  readonly running: boolean;
}

export interface SoloStatsState extends SoloStats {
  /** On the first move. A deal that was only looked at does not count. */
  readonly begin: () => void;
  readonly win: (timeMs: number) => void;
  /** The running game will not be finished: a loss. Does nothing if none is running. */
  readonly giveUp: () => void;
}

const NO_STATS: SoloStats = {
  played: 0,
  won: 0,
  fastestWinMs: null,
  streak: 0,
  bestStreak: 0,
  running: false,
};

export function createSoloStats(storage: SettingsStorage): StoreApi<SoloStatsState> {
  // Games are not saved, so one that was running when the app closed is lost.
  const loaded = lose(read(storage));

  return createStore<SoloStatsState>((set, get) => {
    const save = (stats: SoloStats) => {
      set(stats);
      try {
        storage.write(KEY, JSON.stringify(stats));
      } catch {
        // Not saved, but it still counts until the app closes.
      }
    };
    const current = (): SoloStats => {
      const { played, won, fastestWinMs, streak, bestStreak, running } = get();
      return { played, won, fastestWinMs, streak, bestStreak, running };
    };
    return {
      ...loaded,
      begin: () => save({ ...lose(current()), running: true }),
      win: (timeMs) => {
        const stats = current();
        if (!stats.running) return;
        const streak = stats.streak + 1;
        save({
          played: stats.played + 1,
          won: stats.won + 1,
          fastestWinMs: Math.min(stats.fastestWinMs ?? timeMs, timeMs),
          streak,
          bestStreak: Math.max(stats.bestStreak, streak),
          running: false,
        });
      },
      giveUp: () => {
        if (get().running) save(lose(current()));
      },
    };
  });
}

/** In percent. Null before the first finished game. */
export function winRate({ played, won }: SoloStats): number | null {
  return played === 0 ? null : Math.round((won / played) * 100);
}

function lose(stats: SoloStats): SoloStats {
  return stats.running ? { ...stats, played: stats.played + 1, streak: 0, running: false } : stats;
}

function read(storage: SettingsStorage): SoloStats {
  try {
    const saved: unknown = JSON.parse(String(storage.read(KEY)));
    return isSoloStats(saved) ? saved : NO_STATS;
  } catch {
    return NO_STATS;
  }
}

function isSoloStats(value: unknown): value is SoloStats {
  if (typeof value !== "object" || value === null) return false;
  const stats = value as Partial<Record<keyof SoloStats, unknown>>;
  const isCount = (count: unknown) => Number.isInteger(count) && Number(count) >= 0;
  return (
    [stats.played, stats.won, stats.streak, stats.bestStreak].every(isCount) &&
    (stats.fastestWinMs === null || isCount(stats.fastestWinMs)) &&
    typeof stats.running === "boolean"
  );
}
