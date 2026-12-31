/** A Best of 3 in words. It only reads what the server sent and never works out who won. */
import { MATCH_FORMATS, type SeriesState } from "@solitaire-clash/shared";
import type { ConnectionStatus } from "../../net/transport.ts";
import { endReasonText } from "./format.ts";
import type { MatchOutcome, SeriesGame } from "./matchStore.ts";

export interface Score {
  readonly you: number;
  readonly opponent: number;
}

export function scoreOf({ wins }: SeriesState, you: string): Score {
  return {
    you: wins.find(({ playerId }) => playerId === you)?.wins ?? 0,
    opponent: wins.find(({ playerId }) => playerId !== you)?.wins ?? 0,
  };
}

/** For VoiceOver, which reads "1 : 0" as a time. */
export function spokenScore(series: SeriesState, you: string, opponentName: string): string {
  const score = scoreOf(series, you);
  return `Game ${series.gameNumber}. Score: you ${score.you}, ${opponentName} ${score.opponent}`;
}

/** The verdict from this player's side. Null while the series is not over. */
export function seriesOutcome({ result }: SeriesState, you: string): MatchOutcome | null {
  if (result === null) return null;
  if (result.reason === "aborted") return "aborted";
  if (result.winnerId === null) return "draw";
  return result.winnerId === you ? "win" : "loss";
}

/** Over the result of one game, so that nobody takes it for the end of the series. */
export function gameTitle(gameNumber: number, outcome: MatchOutcome): string {
  switch (outcome) {
    case "win":
      return `Game ${gameNumber} won!`;
    case "loss":
      return `Game ${gameNumber} lost`;
    case "draw":
      return `Game ${gameNumber}: draw`;
    case "aborted":
      return `Game ${gameNumber} stopped`;
  }
}

/** Why the series ended. */
export function seriesReasonText(
  result: NonNullable<SeriesState["result"]>,
  you: string,
  opponentName: string,
): string {
  const { winnerId, reason } = result;
  const won = winnerId === you;
  switch (reason) {
    case "wins":
      return `${won ? "You" : opponentName} won ${MATCH_FORMATS.bestOf3.winsNeeded} games.`;
    case "gamesPlayed":
      if (winnerId === null) return "After the last game, both of you are level.";
      return `After the last game, ${won ? "you have" : `${opponentName} has`} more wins.`;
    case "forfeit":
      // Whoever leaves does not see this screen, so for the player it was the connection.
      return won
        ? `${opponentName} left or did not come back in time.`
        : "You lost the connection and did not come back in time.";
    case "aborted":
      return "The server had to stop the series. It does not count.";
  }
}

export interface GameRow {
  readonly gameNumber: number;
  /** Null if the result never arrived. */
  readonly outcome: MatchOutcome | null;
  readonly verdict: string;
  readonly detail: string;
}

const GAME_VERDICT: Record<MatchOutcome, string> = {
  win: "Won",
  loss: "Lost",
  draw: "Draw",
  aborted: "Stopped",
};

/** One for every game that was started, also those whose result is not known here. */
export function gameRows(
  games: readonly SeriesGame[],
  { gameNumber: gameCount }: SeriesState,
  you: string,
  opponentName: string,
): GameRow[] {
  return Array.from({ length: gameCount }, (_, index) => {
    const gameNumber = index + 1;
    const game = games.find((entry) => entry.gameNumber === gameNumber);
    if (game === undefined) {
      return {
        gameNumber,
        outcome: null,
        verdict: "\u2013",
        detail: "It ended while you were away.",
      };
    }
    const { outcome, result } = game;
    return {
      gameNumber,
      outcome,
      verdict: GAME_VERDICT[outcome],
      detail: endReasonText(result, you, opponentName),
    };
  });
}

/** What giving up the running game means for the series. */
export function resignWarning(series: SeriesState, you: string): string {
  const { winsNeeded, maxGames } = MATCH_FORMATS.bestOf3;
  const score = scoreOf(series, you);
  const theirs = score.opponent + 1;
  const start = `Your opponent wins game ${series.gameNumber}`;
  if (theirs < winsNeeded && series.gameNumber < maxGames) return `${start}. The series goes on.`;
  return theirs === score.you
    ? `${start}, and the series ends in a draw.`
    : `${start} and the series.`;
}

export interface BreakStatus {
  readonly text: string;
  /** Until the next game. Null if nobody knows when it starts. */
  readonly seconds: number | null;
}

/**
 * What the player waits for between two games. The next game can start later than announced, so
 * the countdown never goes below 1.
 */
export function breakStatus({
  nextGameAt,
  now,
  connection,
  restoring,
  opponentAway,
  opponentName,
}: {
  readonly nextGameAt: number | null;
  readonly now: number;
  readonly connection: ConnectionStatus;
  readonly restoring: boolean;
  readonly opponentAway: boolean;
  readonly opponentName: string;
}): BreakStatus {
  if (connection === "closed") return { text: "Disconnected from the match.", seconds: null };
  if (connection !== "connected" || restoring) {
    return { text: "Connection lost. Reconnecting…", seconds: null };
  }
  if (opponentAway) {
    return {
      text: `${opponentName} lost the connection. The next game waits for them.`,
      seconds: null,
    };
  }
  const seconds = nextGameAt === null ? 0 : Math.ceil((nextGameAt - now) / 1000);
  return seconds > 0
    ? { text: "Next game in", seconds }
    : { text: "The next game starts in a moment.", seconds: null };
}
