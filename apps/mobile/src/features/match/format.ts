import type { MatchEndMessage, MoveRejectedMessage, Rank, Suit } from "@solitaire-clash/shared";
import type { MatchOutcome } from "./matchStore.ts";

/** "4:05" for 245 000 ms. Rounds up, so a countdown shows 0:00 only when time is up. */
export function formatClock(ms: number, roundUp: boolean): string {
  const total = Math.max(0, roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export const SUIT_SYMBOLS: Record<Suit, string> = {
  clubs: "♣",
  diamonds: "♦",
  hearts: "♥",
  spades: "♠",
};

export function rankLabel(rank: Rank): string {
  return { 1: "A", 11: "J", 12: "Q", 13: "K" }[rank as 1 | 11 | 12 | 13] ?? String(rank);
}

export const REJECTION_TEXT: Record<MoveRejectedMessage["reason"], string> = {
  malformed: "The server did not understand that move.",
  noCard: "There was no card to move.",
  stockNotEmpty: "The stock still has cards.",
  doesNotFit: "That card does not fit there.",
  matchNotRunning: "The match is not running.",
  finished: "Your game is over. Your opponent is still playing.",
  nothingToUndo: "There is nothing to undo.",
  undoNotAllowed: "Undo is not allowed in this match.",
};

export const OUTCOME_TITLE: Record<MatchOutcome, string> = {
  win: "You won",
  loss: "You lost",
  draw: "Draw",
  aborted: "Match stopped",
};

export function endReasonText(reason: MatchEndMessage["reason"], outcome: MatchOutcome): string {
  switch (reason) {
    case "cleared":
      return outcome === "win" ? "You cleared the board faster." : "Your opponent was faster.";
    case "timeout":
      return outcome === "draw"
        ? "Time ran out with neither player ahead."
        : "Time ran out. Most foundation cards wins, then whoever got there first.";
    case "forfeit":
      return outcome === "win" ? "Your opponent left the match." : "You left or lost connection.";
    case "aborted":
      return "The server had to stop the match. It does not count.";
  }
}
