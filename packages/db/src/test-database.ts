import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { databaseOptions } from "./client.ts";
import {
  deals,
  inventory,
  ledger,
  matches,
  matchPlayers,
  profiles,
  series,
  wallets,
} from "./schema.ts";

type LedgerRow = typeof ledger.$inferInsert;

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

export const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

/** A real Postgres running in this process, before any migration. */
export async function createEmptyDatabase() {
  const client = new PGlite();
  await client.exec(SUPABASE_SETUP);
  return { client, db: drizzle(client, databaseOptions) };
}

/** The same with every migration applied. */
export async function createTestDatabase() {
  const { client, db } = await createEmptyDatabase();
  await migrate(db, { migrationsFolder });

  async function addPlayer(): Promise<string> {
    const id = randomUUID();
    await client.query("insert into auth.users (id) values ($1)", [id]);
    await db.insert(profiles).values({ id, displayName: "Player" });
    return id;
  }

  /** Deletes an account like Supabase Auth does: with its own role, which has no access to our tables. */
  async function deletePlayer(id: string): Promise<void> {
    await client.exec("set role supabase_auth_admin");
    await client.query("delete from auth.users where id = $1", [id]);
    await client.exec("reset role");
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
    return insertMatch({ mode: "arcade", format: "single" }, playerIds);
  }

  /** The same for a game of a Best of 3 between friends. */
  async function addGame(
    seriesId: string,
    gameNumber: number,
    ...playerIds: string[]
  ): Promise<string> {
    return insertMatch({ mode: "friend", format: "bestOf3", seriesId, gameNumber }, playerIds);
  }

  async function addSeries(): Promise<string> {
    const [row] = await db.insert(series).values({}).returning();
    return (row as { id: string }).id;
  }

  async function insertMatch(
    kind: Pick<typeof matches.$inferInsert, "mode" | "format" | "seriesId" | "gameNumber">,
    playerIds: string[],
  ): Promise<string> {
    const [match] = await db
      .insert(matches)
      .values({
        ...kind,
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

  /** Adds the balances that this row leads to, and a key if it has none. */
  async function withBalances(entry: Partial<LedgerRow> & Pick<LedgerRow, "type">) {
    const playerId = entry.playerId ?? randomUUID();
    const [wallet] = await db.select().from(wallets).where(eq(wallets.playerId, playerId));
    const owned = await db.select().from(inventory).where(eq(inventory.playerId, playerId));
    const counts = new Map(owned.map(({ itemId, quantity }) => [itemId, quantity]));
    // Some tests pass broken lists on purpose.
    const items = Array.isArray(entry.items) ? entry.items : [];
    for (const { itemId, quantity } of items) {
      counts.set(itemId, (counts.get(itemId) ?? 0) + quantity);
    }
    return {
      idempotencyKey: randomUUID(),
      coinsAfter: (wallet?.coins ?? 0) + (entry.coins ?? 0),
      gemsAfter: (wallet?.gems ?? 0) + (entry.gems ?? 0),
      xpAfter: (wallet?.xp ?? 0) + (entry.xp ?? 0),
      itemsAfter: [...new Set(items.map(({ itemId }) => itemId))].map((itemId) => ({
        itemId,
        count: counts.get(itemId) ?? 0,
      })),
      ...entry,
    };
  }

  /** Inserts a ledger row with the balances it leads to. */
  async function book(entry: Parameters<typeof withBalances>[0]): Promise<void> {
    await db.insert(ledger).values(await withBalances(entry));
  }

  /** Gives a player coins, gems, XP or items through the ledger. */
  function reward(
    playerId: string,
    changes: Pick<LedgerRow, "coins" | "gems" | "xp" | "items">,
  ): Promise<void> {
    return book({ playerId, type: "rewardGranted", reason: "quest", ...changes });
  }

  return {
    client,
    db,
    addPlayer,
    deletePlayer,
    addDeal,
    addMatch,
    addSeries,
    addGame,
    withBalances,
    book,
    reward,
  };
}

/** When the connection breaks: before anything ran, before the commit, or with the commit's answer. */
export type ConnectionLoss = "begin" | "beforeCommit" | "afterCommit";

/**
 * The same database over a connection that can break. `loss` is asked once for each transaction,
 * and for each query outside of one. The errors are like those of the real driver, address included.
 */
export function createUnreliableDatabase(client: PGlite, loss: () => ConnectionLoss | null) {
  async function run<T>(work: () => Promise<T>): Promise<T> {
    const lossNow = loss();
    // A single query commits by itself, so there is nothing between running it and the commit.
    if (lossNow === "begin" || lossNow === "beforeCommit") throw connectionLost();
    const result = await work();
    if (lossNow === "afterCommit") throw connectionLost();
    return result;
  }
  const unreliable = new Proxy(client, {
    get(target, name) {
      if (name === "query") {
        return (...args: Parameters<PGlite["query"]>) => run(() => target.query(...args));
      }
      if (name === "transaction") {
        return async (work: Parameters<PGlite["transaction"]>[0]) => {
          const lossNow = loss();
          if (lossNow === "begin") throw connectionLost();
          const result = await target.transaction(async (tx) => {
            const result = await work(tx);
            if (lossNow === "beforeCommit") throw connectionLost();
            return result;
          });
          if (lossNow === "afterCommit") throw connectionLost();
          return result;
        };
      }
      const value: unknown = Reflect.get(target, name, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return drizzle({ client: unreliable, ...databaseOptions });
}

function connectionLost(): Error {
  const code = "CONNECTION_CLOSED";
  const address = "db.example";
  const error = new Error(`write ${code} ${address}:5432`);
  return Object.assign(error, { code, errno: code, address, port: 5432 });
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
