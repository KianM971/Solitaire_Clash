import type { QueueMode } from "@solitaire-clash/shared";
import { GLICKO2_START, type Glicko2Rating, type Score, updateRating } from "./glicko2.ts";

export type RatedMode = Extract<QueueMode, "ranked" | "bestOf3">;

export const PLACEMENT_MATCHES = 5;

/** A player's rating in one mode. Use `shownRating` for anything players get to see. */
export interface PlayerRating extends Glicko2Rating {
  /** Rated matches finished in this mode. A best of 3 counts as one. */
  readonly matchesPlayed: number;
}

export const NEW_PLAYER_RATING: PlayerRating = { ...GLICKO2_START, matchesPlayed: 0 };

/** The rating for `PlayerInfo.rating`: null until the placement matches are done. */
export function shownRating(rating: PlayerRating): number | null {
  return rating.matchesPlayed < PLACEMENT_MATCHES ? null : Math.round(rating.rating);
}

export interface RatingChange {
  readonly playerId: string;
  readonly before: PlayerRating;
  readonly after: PlayerRating;
}

/** Computes both new ratings from both current ones, in the same order. */
export type RateMatch = (
  ratings: readonly [PlayerRating, PlayerRating],
) => readonly [PlayerRating, PlayerRating];

/** Where ratings are kept. */
export interface RatingStore {
  /** Gives `NEW_PLAYER_RATING` to players without a rated match in this mode. */
  get(playerId: string, mode: RatedMode): Promise<PlayerRating>;

  /**
   * Reads both ratings, runs `rate` and saves both results and the match id, as one transaction:
   * either everything is saved or nothing, and no other change to these players comes in between.
   *
   * If the match id was saved before, it changes nothing and returns the changes from that time.
   */
  applyMatch(
    matchId: string,
    mode: RatedMode,
    playerIds: readonly [string, string],
    rate: RateMatch,
  ): Promise<readonly RatingChange[]>;
}

export interface RatedMatchResult {
  readonly matchId: string;
  readonly mode: RatedMode;
  readonly playerIds: readonly [string, string];
  /** Null means a draw. */
  readonly winnerId: string | null;
}

/** Updates both players' ratings after a match. Safe to repeat: each match counts once. */
export async function recordMatch(
  store: RatingStore,
  { matchId, mode, playerIds, winnerId }: RatedMatchResult,
): Promise<readonly RatingChange[]> {
  const [first, second] = playerIds;
  if (first === second) throw new Error("A rated match needs two different players");
  if (winnerId !== null && !playerIds.includes(winnerId)) {
    throw new Error("The winner did not play in this match");
  }
  const scoreOf = (playerId: string): Score => {
    if (winnerId === null) return 0.5;
    return winnerId === playerId ? 1 : 0;
  };

  return store.applyMatch(matchId, mode, playerIds, ([a, b]) => [
    afterMatch(a, b, scoreOf(first)),
    afterMatch(b, a, scoreOf(second)),
  ]);
}

function afterMatch(player: PlayerRating, opponent: PlayerRating, score: Score): PlayerRating {
  return {
    ...updateRating(player, [{ opponent, score }]),
    matchesPlayed: player.matchesPlayed + 1,
  };
}

/** For tests and local play. Everything is lost when the server stops. */
export function createMemoryRatingStore(): RatingStore {
  const ratings = new Map<string, PlayerRating>();
  const matches = new Map<string, readonly RatingChange[]>();
  const keyOf = (playerId: string, mode: RatedMode) => `${mode}:${playerId}`;
  const read = (playerId: string, mode: RatedMode) =>
    ratings.get(keyOf(playerId, mode)) ?? NEW_PLAYER_RATING;

  return {
    async get(playerId, mode) {
      return read(playerId, mode);
    },

    // There is no `await` in here, so nothing else can run in between.
    async applyMatch(matchId, mode, [first, second], rate) {
      const earlier = matches.get(matchId);
      if (earlier) return earlier;

      const before = [read(first, mode), read(second, mode)] as const;
      const after = rate(before);
      const changes: readonly RatingChange[] = [
        { playerId: first, before: before[0], after: after[0] },
        { playerId: second, before: before[1], after: after[1] },
      ];
      for (const change of changes) ratings.set(keyOf(change.playerId, mode), change.after);
      matches.set(matchId, changes);
      return changes;
    },
  };
}
