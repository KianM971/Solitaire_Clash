import type { MatchFormat, MatchMode, SeriesState } from "@solitaire-clash/shared";
import { matchRewardId, type RewardRequest } from "../economy/index.ts";

/** A match that is over, with all its games. */
export interface FinishedMatch {
  /** Of the last game. */
  readonly matchId: string;
  readonly mode: MatchMode;
  readonly format: MatchFormat;
  readonly result: NonNullable<SeriesState["result"]>;
  /** Who gave up the whole match: quit, or did not come back. Not for one game of a series. */
  readonly forfeitedBy: string | null;
  readonly players: readonly {
    readonly playerId: string;
    /** Moves that were not undone, in all games together. */
    readonly keptMoves: number;
  }[];
}

/** Who gets which reward after a match (CLAUDE.md §10). A player who gets nothing is left out. */
export function findRewards(match: FinishedMatch, minMovesWithoutWin: number): RewardRequest[] {
  const { matchId, mode, format, result, forfeitedBy, players } = match;
  if (result.reason === "aborted") return [];
  return players.flatMap(({ playerId, keptMoves }) => {
    const outcome =
      result.winnerId === null ? "draw" : result.winnerId === playerId ? "win" : "loss";
    if (playerId === forfeitedBy) return [];
    // Otherwise losing at once or waiting for a draw, again and again, would earn rewards.
    if (outcome !== "win" && keptMoves < minMovesWithoutWin) return [];
    const rewardId = matchRewardId(mode, format, outcome);
    return [{ playerId, reason: "matchPlayed", rewardId, matchId }];
  });
}
