import {
  and,
  type Database,
  eq,
  matches,
  matchMoves,
  matchPlayers,
  profiles,
  series,
  sql,
} from "@solitaire-clash/db";
import type {
  MatchEndRecord,
  MatchStartRecord,
  MatchStore,
  MoveRecord,
  SeriesEndRecord,
} from "../match/services.ts";
import { inTransaction, safely } from "./database.ts";

/**
 * Keeps the history of matches in Postgres. Player, match, series and deal ids must be UUIDs.
 *
 * The database stores moves and results by seat. The seats are remembered here and not looked up,
 * because a deleted account is no longer named in its running match.
 */
export class PostgresMatchStore implements MatchStore {
  readonly #db: Database;
  /**
   * The players of each running match and series, by its id and in the order of their seats. One
   * that is aborted stays here until the server restarts, which is what usually aborts it.
   */
  readonly #seats = new Map<string, readonly string[]>();

  constructor(db: Database) {
    this.#db = db;
  }

  async matchStarted(record: MatchStartRecord): Promise<void> {
    const { matchId, seriesId, playerIds } = record;
    await inTransaction(this.#db, async (tx) => {
      // With the first game. The others find it there.
      if (seriesId !== null) await tx.insert(series).values({ id: seriesId }).onConflictDoNothing();
      await tx.insert(matches).values({
        id: matchId,
        mode: record.mode,
        format: record.format,
        seriesId,
        gameNumber: record.gameNumber,
        dealId: record.dealId,
        swapRedSuits: record.transform.swapRedSuits,
        swapBlackSuits: record.transform.swapBlackSuits,
        swapColors: record.transform.swapColors,
        startsAt: new Date(record.startsAt),
        deadline: record.endsAt === null ? null : new Date(record.endsAt),
      });
      await tx.insert(matchPlayers).values(
        playerIds.map((playerId, seat) => ({
          matchId,
          seat,
          // Null if the account was deleted since the player joined, for example between two games.
          playerId: sql`(${tx
            .select({ id: profiles.id })
            .from(profiles)
            .where(eq(profiles.id, playerId))})`,
        })),
      );
    });
    this.#seats.set(matchId, playerIds);
    if (seriesId !== null) this.#seats.set(seriesId, playerIds);
  }

  async moveAccepted({ matchId, playerId, seq, move, playedAt }: MoveRecord): Promise<void> {
    const seat = this.#seatOf(playerId, matchId);
    await safely(() =>
      this.#db
        .insert(matchMoves)
        .values({ matchId, seat, seq, move, playedAt: new Date(playedAt) }),
    );
  }

  async matchEnded({ matchId, winnerId, reason, endedAt }: MatchEndRecord): Promise<void> {
    const winnerSeat = winnerId === null ? null : this.#seatOf(winnerId, matchId);
    await inTransaction(this.#db, async (tx) => {
      await tx
        .update(matches)
        .set({ endedAt: new Date(endedAt), endReason: reason })
        .where(eq(matches.id, matchId));
      for (const seat of this.#seatsOf(matchId).keys()) {
        const result = winnerSeat === null ? "draw" : winnerSeat === seat ? "win" : "loss";
        await tx
          .update(matchPlayers)
          .set({ result })
          .where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.seat, seat)));
      }
    });
    this.#seats.delete(matchId);
  }

  async seriesEnded({ seriesId, winnerId, reason, endedAt }: SeriesEndRecord): Promise<void> {
    const winnerSeat = winnerId === null ? null : this.#seatOf(winnerId, seriesId);
    await safely(() =>
      this.#db
        .update(series)
        .set({ endedAt: new Date(endedAt), endReason: reason, winnerSeat })
        .where(eq(series.id, seriesId)),
    );
    this.#seats.delete(seriesId);
  }

  #seatsOf(id: string): readonly string[] {
    const playerIds = this.#seats.get(id);
    // Its start could not be saved, or it is over already.
    if (playerIds === undefined) throw new Error(`No running match or series ${id} is stored`);
    return playerIds;
  }

  #seatOf(playerId: string, id: string): number {
    const seat = this.#seatsOf(id).indexOf(playerId);
    if (seat === -1) throw new Error(`Somebody without a seat in ${id} is named`);
    return seat;
  }
}
