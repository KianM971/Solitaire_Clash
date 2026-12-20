import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { databaseOptions } from "./client.ts";
import { deals, ledger, matches, matchPlayers, profiles } from "./schema.ts";

/** The parts of a Supabase project that the migrations and the security tests rely on. */
const SUPABASE_SETUP = `
  create role anon;
  create role authenticated;
  create role supabase_auth_admin;
  create schema auth authorization supabase_auth_admin;
  create table auth.users (id uuid primary key);
  alter table auth.users owner to supabase_auth_admin;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;

/** A real Postgres running in this process, with every migration applied. */
export async function createTestDatabase() {
  const client = new PGlite();
  await client.exec(SUPABASE_SETUP);
  const db = drizzle(client, databaseOptions);
  const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));
  await migrate(db, { migrationsFolder });

  async function addPlayer(): Promise<string> {
    const id = randomUUID();
    await client.query("insert into auth.users (id) values ($1)", [id]);
    await db.insert(profiles).values({ id, displayName: "Player" });
    return id;
  }

  async function addDeal(): Promise<string> {
    const seed = (randomUUID() + randomUUID()).replaceAll("-", "");
    const [deal] = await db
      .insert(deals)
      .values({ seed, drawCount: 1, difficulty: 0.5, solutionLength: 100 })
      .returning();
    return (deal as { id: string }).id;
  }

  /** A running match with these players in seats 0, 1, ... */
  async function addMatch(...playerIds: string[]): Promise<string> {
    const [match] = await db
      .insert(matches)
      .values({
        mode: "arcade",
        dealId: await addDeal(),
        swapRedSuits: true,
        swapBlackSuits: false,
        swapColors: false,
        startsAt: new Date(),
      })
      .returning();
    const matchId = (match as { id: string }).id;
    if (playerIds.length > 0) {
      await db
        .insert(matchPlayers)
        .values(playerIds.map((playerId, seat) => ({ matchId, seat, playerId })));
    }
    return matchId;
  }

  /** Gives a player coins, gems, XP or items through the ledger. */
  async function reward(
    playerId: string,
    changes: Pick<typeof ledger.$inferInsert, "coins" | "gems" | "xp" | "items">,
  ): Promise<void> {
    await db.insert(ledger).values({
      playerId,
      idempotencyKey: randomUUID(),
      type: "rewardGranted",
      reason: "quest",
      ...changes,
    });
  }

  return { client, db, addPlayer, addDeal, addMatch, reward };
}

/** Runs a query that must fail and returns the Postgres error code and constraint. */
export async function failure(query: PromiseLike<unknown>): Promise<string> {
  try {
    await query;
  } catch (error) {
    const cause = ((error as Error).cause ?? error) as { code?: string; constraint?: string };
    return cause.constraint ?? cause.code ?? String(error);
  }
  throw new Error("The query succeeded but should have failed");
}
