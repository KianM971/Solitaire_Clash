import { isDeepStrictEqual } from "node:util";
import {
  and,
  asc,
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
 *
 * A record that is saved already is compared with what is there, so repeating it is safe and
 * replacing it is impossible.
 */
export class PostgresMatchStore implements MatchStore {
  readonly #db: Database;
  /** The players of each match and series until `forget`, by its id and in the order of their seats. */
  readonly #seats = new Map<string, readonly string[]>();

  constructor(db: Database) {
    this.#db = db;
  }

  async matchStarted(record: MatchStartRecord): Promise<void> {
    const { matchId, seriesId, playerIds } = record;
    // Not after saving: an attempt without an answer can end so late that the match is forgotten.
    for (const id of [matchId, seriesId]) {
      if (id !== null && !this.#seats.has(id)) this.#seats.set(id, playerIds);
    }
    const match = {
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
    };
    await inTransaction(this.#db, async (tx) => {
      // With the first game. The others find it there.
      if (seriesId !== null) await tx.insert(series).values({ id: seriesId }).onConflictDoNothing();
      const added = await tx
        .insert(matches)
        .values(match)
        .onConflictDoNothing({ target: matches.id })
        .returning({ id: matches.id });
      if (added.length === 0) {
        if (await isStored(tx, match, playerIds)) return;
        throw new Error(`Another match is stored as ${matchId}`);
      }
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
  }

  async moveAccepted({ matchId, playerId, seq, move, playedAt }: MoveRecord): Promise<void> {
    const seat = this.#seatOf(playerId, matchId);
    const stored = await safely(() =>
      this.#db
        .insert(matchMoves)
        .values({ matchId, seat, seq, move, playedAt: new Date(playedAt) })
        // Changes nothing, and finds the move that is there only if it is the same one.
        .onConflictDoUpdate({
          target: [matchMoves.matchId, matchMoves.seat, matchMoves.seq],
          set: { seq },
          setWhere: sql`${matchMoves.move} = excluded.move and ${matchMoves.playedAt} = excluded.played_at`,
        })
        .returning({ seq: matchMoves.seq }),
    );
    if (stored.length === 0) {
      throw new Error(`Another move is stored as number ${seq} of seat ${seat} in ${matchId}`);
    }
  }

  async matchEnded({ matchId, winnerId, reason, endedAt }: MatchEndRecord): Promise<void> {
    const winnerSeat = winnerId === null ? null : this.#seatOf(winnerId, matchId);
    const results = this.#seatsOf(matchId).map((_, seat) =>
      winnerSeat === null ? "draw" : winnerSeat === seat ? "win" : "loss",
    );
    const end = { endedAt: new Date(endedAt), endReason: reason };
    await inTransaction(this.#db, async (tx) => {
      const { endedAt, endReason } = matches;
      const [stored] = await tx
        .select({ endedAt, endReason })
        .from(matches)
        .where(eq(matches.id, matchId));
      if (stored === undefined) throw notRunning(matchId);
      if (stored.endedAt !== null) {
        const seats = await seatsIn(tx, matchId);
        const storedResults = seats.map(({ result }) => result);
        if (isDeepStrictEqual([stored, storedResults], [end, results])) return;
        throw notRunning(matchId);
      }
      await tx.update(matches).set(end).where(eq(matches.id, matchId));
      for (const [seat, result] of results.entries()) {
        await tx
          .update(matchPlayers)
          .set({ result })
          .where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.seat, seat)));
      }
    });
  }

  async seriesEnded({ seriesId, winnerId, reason, endedAt }: SeriesEndRecord): Promise<void> {
    const winnerSeat = winnerId === null ? null : this.#seatOf(winnerId, seriesId);
    const end = { endedAt: new Date(endedAt), endReason: reason, winnerSeat };
    await inTransaction(this.#db, async (tx) => {
      const [stored] = await tx.select().from(series).where(eq(series.id, seriesId));
      if (stored === undefined) throw notRunning(seriesId);
      if (stored.endedAt === null) {
        await tx.update(series).set(end).where(eq(series.id, seriesId));
      } else if (!isDeepStrictEqual(stored, { id: seriesId, ...end })) throw notRunning(seriesId);
    });
  }

  forget(ids: readonly string[]): void {
    for (const id of ids) this.#seats.delete(id);
  }

  #seatsOf(id: string): readonly string[] {
    const playerIds = this.#seats.get(id);
    if (playerIds === undefined) throw notRunning(id);
    return playerIds;
  }

  #seatOf(playerId: string, id: string): number {
    const seat = this.#seatsOf(id).indexOf(playerId);
    if (seat === -1) throw new Error(`Somebody without a seat in ${id} is named`);
    return seat;
  }
}

/** Its start could not be saved, or it ended already, and in another way. */
function notRunning(id: string): Error {
  return new Error(`No running match or series ${id} is stored`);
}

/** Whether exactly this match was saved before. */
async function isStored(
  tx: Database,
  match: typeof matches.$inferInsert & { readonly id: string },
  playerIds: readonly string[],
): Promise<boolean> {
  const [row] = await tx.select().from(matches).where(eq(matches.id, match.id));
  const running = { tableId: null, endedAt: null, endReason: null };
  const seats = await seatsIn(tx, match.id);
  return (
    isDeepStrictEqual(row, { ...match, ...running }) &&
    seats.length === playerIds.length &&
    // Null if the account was deleted.
    seats.every(({ playerId }, seat) => playerId === null || playerId === playerIds[seat])
  );
}

function seatsIn(tx: Database, matchId: string) {
  return tx
    .select({ playerId: matchPlayers.playerId, result: matchPlayers.result })
    .from(matchPlayers)
    .where(eq(matchPlayers.matchId, matchId))
    .orderBy(asc(matchPlayers.seat));
}
