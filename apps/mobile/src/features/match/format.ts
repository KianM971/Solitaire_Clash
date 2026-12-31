import {
  type BalanceChange,
  DECK_SIZE,
  type FinalStanding,
  type MatchEndMessage,
  type MatchFormat,
  type MoveRejectedMessage,
} from "@solitaire-clash/shared";
import type { MatchOutcome } from "./matchStore.ts";

/** "4:05" for 245 000 ms. Rounds up, so a countdown shows 0:00 only when time is up. */
export function formatClock(ms: number, roundUp: boolean): string {
  const total = Math.max(0, roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export const FORMAT_TEXT: Readonly<
  Record<MatchFormat, { readonly name: string; readonly detail: string }>
> = {
  single: { name: "1v1", detail: "First to clear the deal wins. You have 10 minutes." },
  bestOf3: { name: "Best of 3", detail: "First to win 2 games. You have 10 minutes for each." },
  timeLimit: { name: "2-minute", detail: "The most cards home after 2 minutes wins." },
};

/** From `/invite?format=`. Anything else is "single". */
export function formatFromRoute(value: unknown): MatchFormat {
  return value === "timeLimit" || value === "bestOf3" ? value : "single";
}

/** A server that does not know a format yet starts a single game instead. The host must know that. */
export function otherFormatText(chosen: MatchFormat, played: MatchFormat): string | null {
  if (played === chosen) return null;
  return `This server can't play ${FORMAT_TEXT[chosen].name} yet. You are playing ${FORMAT_TEXT[played].name}.`;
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

/** Why the match ended, from this player's side. Only puts the server's verdict into words. */
export function endReasonText(result: MatchEndMessage, you: string, opponentName: string): string {
  const { reason, winnerId, forfeit, standings } = result;
  const won = winnerId === you;
  const [first, second] = standings;
  const sameCount = first !== undefined && first.foundationCount === second?.foundationCount;
  switch (reason) {
    case "cleared":
      if (winnerId === null) return "You both cleared the deal at the same time.";
      return won ? "You cleared the deal first." : `${opponentName} cleared the deal first.`;
    case "timeout":
      if (winnerId === null) {
        return first?.foundationCount === 0
          ? "Time ran out, and nobody had a card on the foundations."
          : "Time ran out with both players level.";
      }
      if (sameCount) {
        return `Time ran out. You both had the same number of cards, but ${won ? "you" : opponentName} got there first.`;
      }
      return `Time ran out. ${won ? "You" : opponentName} had more cards on the foundations.`;
    case "forfeit": {
      if (forfeit === null) return won ? "Your opponent left the match." : "You left the match.";
      const who = forfeit.playerId === you ? "You" : opponentName;
      return forfeit.kind === "quit"
        ? `${who} gave up.`
        : `${who} lost the connection and did not come back in time.`;
    }
    case "aborted":
      return "The server had to stop the match. It does not count.";
  }
}

export interface StandingRow {
  readonly label: string;
  readonly you: string;
  readonly opponent: string;
}

/** The server's final standings as table rows. */
export function standingRows(
  { standings }: MatchEndMessage,
  you: string,
  startsAt: number,
): StandingRow[] {
  const mine = standings.find((entry) => entry.playerId === you);
  const theirs = standings.find((entry) => entry.playerId !== you);
  if (mine === undefined || theirs === undefined) return [];
  const row = (label: string, value: (entry: FinalStanding) => string): StandingRow => ({
    label,
    you: value(mine),
    opponent: value(theirs),
  });
  return [
    row("Foundation cards", (entry) => `${entry.foundationCount} / ${DECK_SIZE}`),
    // On each player's own clock, so penalties are included. It decides if the cards are equal.
    row("Reached at", ({ foundationCountSince }) =>
      foundationCountSince === null ? "\u2013" : formatRaceTime(foundationCountSince - startsAt),
    ),
    ...(mine.penaltyMs + theirs.penaltyMs > 0
      ? [row("Undo penalty", (entry) => `+${entry.penaltyMs / 1000} s`)]
      : []),
    row("Moves and undos", (entry) => String(entry.moveCount)),
  ];
}

/** "50 coins", with the server's number. */
export function rewardText({ currency, amount }: BalanceChange): string {
  if (currency === "xp") return `${amount} XP`;
  return `${amount} ${amount === 1 ? currency.slice(0, -1) : currency}`;
}

/** "4:05.3": with tenths, because close matches are decided by less than a second. */
export function formatRaceTime(ms: number): string {
  const tenths = Math.floor(Math.max(0, ms) / 100);
  return `${formatClock(Math.floor(tenths / 10) * 1000, false)}.${tenths % 10}`;
}
