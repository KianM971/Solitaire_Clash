import { isCleared } from "@solitaire-clash/shared";
import type { MatchState } from "../match/matchStore.ts";

/** Only what is new compared to normal solitaire, one line at a time (CLAUDE.md §13). */
const HINTS: readonly { readonly untilMove: number; readonly text: string }[] = [
  { untilMove: 1, text: "Clear all your cards before the ghost does." },
  { untilMove: 7, text: "The orange bar at the top shows how far the ghost is." },
  { untilMove: 14, text: "If time runs out, the most cards on the foundations wins." },
];

/** What to tell the player now. Null once they know it all, or when the match has news itself. */
export function raceHint({
  phase,
  finished,
  game,
  progress,
}: Pick<MatchState, "phase" | "finished" | "game" | "progress">): string | null {
  if (phase !== "playing" || finished || game === null) return null;
  const { state } = game.history;
  if (isCleared(state) || progress.some((entry) => entry.clearedAt !== null)) return null;
  return HINTS.find(({ untilMove }) => state.moveCount < untilMove)?.text ?? null;
}
