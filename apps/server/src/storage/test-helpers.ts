import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { type Database, deals, matches, profiles, sql } from "@solitaire-clash/db";
import type { createTestDatabase } from "@solitaire-clash/db/test-database";
import {
  ACCOUNT_ROOM,
  type AccountServerMessages,
  type AccountSnapshot,
} from "@solitaire-clash/shared";
import { expect, vi } from "vitest";
import type {
  EconomyStore,
  EconomyTransaction,
  LedgerEntry,
  TableMatch,
} from "../economy/index.ts";
import { createGameServer } from "../index.ts";
import { DEFAULT_MATCH_CONFIG, type MatchConfig } from "../match/config.ts";
import { createClient } from "../match/test-helpers.ts";
import type { AuthProvider } from "../players/accounts.ts";
import { createPostgresEconomyStore } from "./economy-store.ts";
import { createDatabaseServices } from "./online-services.ts";

export type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;

/** In place of Supabase Auth: the token "guest:anna" belongs to the player `ids.anna`. */
export function createFakeAuth(db: Database, ids: Readonly<Record<string, string>>): AuthProvider {
  return {
    async checkToken(token) {
      const playerId = ids[String(token).replace("guest:", "")];
      return playerId === undefined
        ? { ok: false, reason: "invalidToken" }
        : { ok: true, playerId, isGuest: true };
    },
    async deleteUser(playerId) {
      await db.execute(sql`delete from auth.users where id = ${playerId}`);
    },
  };
}

/** A game server with the services for online play. Only the login is fake. */
export async function startOnlineServer(
  db: Database,
  ids: Readonly<Record<string, string>>,
  config: Partial<MatchConfig> = {},
  auth: AuthProvider = createFakeAuth(db, ids),
  waits?: Parameters<typeof createDatabaseServices>[2],
) {
  const services = createDatabaseServices(db, auth, waits);
  const server = createGameServer(services, {
    ...DEFAULT_MATCH_CONFIG,
    startDelayMs: 0,
    seriesBreakMs: 50,
    progressIntervalMs: 10,
    maxMessagesPerSecond: 10_000,
    ...config,
  });
  await server.listen(0, "127.0.0.1");
  const address = server.transport.server?.address() as AddressInfo;
  return { port: address.port, services, stop: () => server.gracefullyShutdown(false) };
}

const WAIT = { timeout: 10_000 };

/** Opens an account room. The login is the one of `createFakeAuth`, unless there is a token. */
export async function openAccount(port: number, name: string, token = `guest:${name}`) {
  const client = createClient(port, name);
  client.auth.token = token;
  const room = await client.create(ACCOUNT_ROOM);
  room.reconnection.enabled = false;
  const received: { type: string; message: unknown }[] = [];
  const closeCodes: number[] = [];
  room.onMessage("*", (type, message) => received.push({ type: String(type), message }));
  room.onLeave((code) => {
    closeCodes.push(code);
  });
  const all = <T extends keyof AccountServerMessages>(type: T) =>
    received
      .filter((item) => item.type === type)
      .map((item) => item.message) as never as AccountServerMessages[T][];
  const wait = <T extends keyof AccountServerMessages>(type: T, count = 1) =>
    vi.waitFor(() => {
      const messages = all(type);
      if (messages.length < count) throw new Error(`Still waiting for ${type}`);
      return messages.at(-1) as AccountServerMessages[T];
    }, WAIT);
  /** Waits for an account that is like this. */
  const waitFor = (expected: Partial<AccountSnapshot>) =>
    vi.waitFor(() => expect(all("account").at(-1)).toMatchObject(expected), WAIT);
  return { room, closeCodes, all, wait, waitFor };
}

/** Leaves only these deals to be played. */
export async function useDeals(db: Database, seeds: readonly string[]): Promise<void> {
  await db.update(deals).set({ retired: true });
  await db
    .insert(deals)
    .values(
      seeds.map((seed) => ({ seed, drawCount: 1 as const, difficulty: 1, solutionLength: 99 })),
    );
}

/** An error like the ones Postgres sends, for example "40001" for a lost race. */
export function postgresError(code: string, constraint?: string): Error {
  return Object.assign(new Error("Simulated"), { severity: "ERROR", code, constraint });
}

/**
 * The Postgres store for tests that use names such as "anna" and "m1" as ids. Gives each name a
 * UUID, and creates the player or match behind it when an entry needs one. Every store has its own
 * UUIDs, so many stores can share a database and each one starts empty.
 *
 * The database cannot store Arcade table matches yet. They are kept in memory here, so that the
 * tests of entry fees and payouts can check what the ledger does with them.
 */
export function createNamedStore(db: Database): EconomyStore {
  const uuids = new Map<string, string>();
  const names = new Map<string, string>();
  let tableMatches = new Map<string, TableMatch>();

  function uuidOf(name: string): string {
    const uuid = uuids.get(name) ?? randomUUID();
    uuids.set(name, uuid);
    names.set(uuid, name);
    return uuid;
  }
  const nameOf = (uuid: string) => names.get(uuid) as string;

  function rename(entry: LedgerEntry, to: (id: string) => string): LedgerEntry {
    const { event } = entry;
    const renamed = { ...event, id: to(event.id) };
    return {
      ...entry,
      playerId: to(entry.playerId),
      event:
        "matchId" in renamed && renamed.matchId !== null
          ? { ...renamed, matchId: to(renamed.matchId) }
          : renamed,
    };
  }

  /** PGlite runs one transaction at a time, so this is always the one that is running. */
  let current = db;
  const store = createPostgresEconomyStore({
    transaction: (work, config) =>
      db.transaction((tx) => {
        current = tx;
        return work(tx);
      }, config),
  } as Pick<Database, "transaction"> as Database);

  async function addPlayer(id: string): Promise<void> {
    await current.execute(sql`insert into auth.users (id) values (${id}) on conflict do nothing`);
    await current.insert(profiles).values({ id, displayName: "Player" }).onConflictDoNothing();
  }

  async function addMatch(id: string): Promise<void> {
    const dealId = "00000000-0000-4000-8000-000000000000";
    await current
      .insert(deals)
      .values({
        id: dealId,
        seed: "0".repeat(64),
        drawCount: 1,
        difficulty: 1,
        solutionLength: 100,
      })
      .onConflictDoNothing();
    await current
      .insert(matches)
      .values({
        id,
        mode: "arcade",
        format: "single",
        dealId,
        swapRedSuits: false,
        swapBlackSuits: false,
        swapColors: false,
        startsAt: new Date(),
      })
      .onConflictDoNothing();
  }

  function named(tx: EconomyTransaction, tables: Map<string, TableMatch>): EconomyTransaction {
    return {
      getAccount: (playerId) => tx.getAccount(uuidOf(playerId)),
      async findEntry(playerId, key) {
        const entry = await tx.findEntry(uuidOf(playerId), key);
        return entry === null ? null : rename(entry, nameOf);
      },
      async listEntries(playerId) {
        const entries = await tx.listEntries(uuidOf(playerId));
        return entries.map((entry) => rename(entry, nameOf));
      },
      async appendEntry(entry) {
        const renamed = rename(entry, uuidOf);
        const { event } = renamed;
        await tx.getAccount(renamed.playerId); // Rejects if the transaction has already ended.
        await addPlayer(renamed.playerId);
        if ("matchId" in event && event.matchId !== null) await addMatch(event.matchId);
        await tx.appendEntry(renamed);
      },
      getEquipped: (playerId) => tx.getEquipped(uuidOf(playerId)),
      setEquipped: (playerId, slot, itemId) => tx.setEquipped(uuidOf(playerId), slot, itemId),
      findTableMatch: async (matchId) => tables.get(matchId) ?? null,
      async saveTableMatch(match) {
        tables.set(match.matchId, match);
      },
    };
  }

  return {
    transaction: (work) =>
      store.transaction(async (tx) => {
        const tables = new Map(tableMatches);
        const result = await work(named(tx, tables));
        tableMatches = tables; // Nothing can fail after this in PGlite.
        return result;
      }),
  };
}
