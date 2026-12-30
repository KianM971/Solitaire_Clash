import { and, asc, type Database, deals, eq, notInArray, sql } from "@solitaire-clash/db";
import type { DealSource } from "../match/services.ts";
import { safely } from "./database.ts";

/**
 * Takes Draw-1 deals from the pool in the database: a random one of those that were used least.
 * `excludedDealIds` must be UUIDs.
 */
export function createPostgresDeals(db: Database): DealSource {
  return {
    async take(excludedDealIds) {
      // Picking and counting is one statement, so no use is lost. A match that asks at the same
      // moment skips the locked deal and gets another one instead of waiting for it.
      const picked = db
        .select({ id: deals.id })
        .from(deals)
        .where(
          and(
            eq(deals.drawCount, 1),
            eq(deals.retired, false),
            notInArray(deals.id, [...excludedDealIds]),
          ),
        )
        .orderBy(asc(deals.useCount), sql`random()`)
        .limit(1)
        .for("update", { skipLocked: true });
      const [deal] = await safely(() =>
        db
          .update(deals)
          .set({ useCount: sql`${deals.useCount} + 1` })
          .where(sql`${deals.id} = (${picked})`)
          .returning({ dealId: deals.id, seed: deals.seed }),
      );
      if (deal === undefined) throw new Error("No unused deal left");
      return deal;
    },
  };
}

export type NewDeal = Pick<
  typeof deals.$inferInsert,
  "seed" | "drawCount" | "difficulty" | "solutionLength"
>;

/** Postgres allows 65,535 values per query, and each deal has 4. */
const DEALS_PER_QUERY = 1_000;

/** Adds deals to the pool and returns how many were new. Deals that are there already stay as is. */
export async function addDeals(db: Database, newDeals: readonly NewDeal[]): Promise<number> {
  let added = 0;
  for (let start = 0; start < newDeals.length; start += DEALS_PER_QUERY) {
    const batch = newDeals
      .slice(start, start + DEALS_PER_QUERY)
      .map(({ seed, drawCount, difficulty, solutionLength }) => ({
        seed,
        drawCount,
        difficulty,
        solutionLength,
      }));
    const rows = await safely(() =>
      db.insert(deals).values(batch).onConflictDoNothing().returning({ id: deals.id }),
    );
    added += rows.length;
  }
  return added;
}
