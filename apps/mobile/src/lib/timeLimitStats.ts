/** The best 2-minute game alone on this phone. Pure, like soloStats.ts, and separate from it. */
import { DECK_SIZE } from "@solitaire-clash/shared";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { SettingsStorage } from "./settings";

const KEY = "solitaireclash.timeLimitBest";

export type TimeLimitResult =
  | { readonly cleared: true; readonly timeMs: number }
  /** The cards on the foundations when the time was up. */
  | { readonly cleared: false; readonly cards: number };

export interface TimeLimitStats {
  /** Null until a game ended with at least one card on the foundations. */
  readonly best: TimeLimitResult | null;
  /** Says whether it is a new best. */
  readonly record: (result: TimeLimitResult) => boolean;
}

/** Cleared beats not cleared, then the faster time, then more cards. Equal is not better. */
export function isBetter(result: TimeLimitResult, best: TimeLimitResult | null): boolean {
  if (best === null) return result.cleared || result.cards > 0;
  if (result.cleared) return !best.cleared || result.timeMs < best.timeMs;
  return !best.cleared && result.cards > best.cards;
}

export function createTimeLimitStats(storage: SettingsStorage): StoreApi<TimeLimitStats> {
  return createStore<TimeLimitStats>((set, get) => ({
    best: read(storage),
    record: (result) => {
      if (!isBetter(result, get().best)) return false;
      set({ best: result });
      try {
        storage.write(KEY, JSON.stringify(result));
      } catch {
        // Not saved, but it still counts until the app closes.
      }
      return true;
    },
  }));
}

function read(storage: SettingsStorage): TimeLimitResult | null {
  try {
    const saved: unknown = JSON.parse(String(storage.read(KEY)));
    return isResult(saved) ? saved : null;
  } catch {
    return null;
  }
}

function isResult(value: unknown): value is TimeLimitResult {
  if (typeof value !== "object" || value === null) return false;
  const { cleared, timeMs, cards } = value as Record<string, unknown>;
  if (cleared === true) return Number.isInteger(timeMs) && Number(timeMs) >= 0;
  return (
    cleared === false && Number.isInteger(cards) && Number(cards) > 0 && Number(cards) < DECK_SIZE
  );
}
