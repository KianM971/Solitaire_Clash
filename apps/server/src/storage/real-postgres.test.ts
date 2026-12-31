/**
 * What happens at the same moment, over many connections to a real Postgres. PGlite has only one, so
 * the other tests cannot show it. Skipped without TEST_DATABASE_URL, see the README of packages/db.
 */

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  countPendingMigrations,
  createDatabase,
  deals,
  eq,
  inventory,
  ledger,
  matches,
  matchMoves,
  matchPlayers,
  migrateDatabase,
  profiles,
  sql,
  wallets,
} from "@solitaire-clash/db";
import { createRealDatabase } from "@solitaire-clash/db/test-real-database";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Economy } from "../economy/index.ts";
import type { MatchStartRecord } from "../match/services.ts";
import { inTransaction } from "./database.ts";
import { createPostgresDeals } from "./deals.ts";
import { createDatabaseServices } from "./online-services.ts";
import { createPostgresProfiles } from "./profile-store.ts";
import { createFakeAuth } from "./test-helpers.ts";

const url = process.env.TEST_DATABASE_URL ?? "";
const PRODUCT = "back.candy"; // 20 coins
const DAY_1 = 25; // Coins. Enough for one product and not for two.

describe.skipIf(url === "")(
  "on a real Postgres",
  () => {
    let real: Awaited<ReturnType<typeof createRealDatabase>>;
    let db: ReturnType<typeof createDatabase>;
    let services: ReturnType<typeof createDatabaseServices>;
    let economy: Economy;

    beforeAll(async () => {
      real = await createRealDatabase(url);
      // Every migration on an empty database, the same way as in a deploy.
      await migrateDatabase(real);
      db = createDatabase(real);
      services = createDatabaseServices(db, createFakeAuth(db, {}));
      economy = services.economy;
    }, 60_000);
    afterAll(async () => {
      await db?.$client.end({ timeout: 5 });
      await real?.drop();
    });

    async function addUser(): Promise<string> {
      const id = randomUUID();
      await db.execute(sql`insert into auth.users (id) values (${id})`);
      return id;
    }

    async function addPlayer(): Promise<string> {
      const id = await addUser();
      await createPostgresProfiles(db).findOrCreate(id);
      return id;
    }

    async function addDeals(count: number): Promise<void> {
      const seed = () => (randomUUID() + randomUUID()).replaceAll("-", "");
      await db.insert(deals).values(
        Array.from({ length: count }, () => ({
          seed: seed(),
          drawCount: 1 as const,
          difficulty: 1,
          solutionLength: 99,
        })),
      );
    }

    /** Runs all of these at once. The connections are open already, so they really overlap. */
    async function atOnce<T>(count: number, work: (index: number) => Promise<T>) {
      await Promise.all(Array.from({ length: 10 }, () => db.execute(sql`select pg_sleep(0.05)`)));
      return Promise.allSettled(Array.from({ length: count }, (_, index) => work(index)));
    }

    const valuesOf = <T>(results: readonly PromiseSettledResult<T>[]): T[] =>
      results.map((result) => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
      });
    const failuresOf = (results: readonly PromiseSettledResult<unknown>[]): unknown[] =>
      results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));

    const entriesOf = (playerId: string) =>
      db.select().from(ledger).where(eq(ledger.playerId, playerId)).orderBy(ledger.seq);
    const walletOf = async (playerId: string) =>
      (await db.select().from(wallets).where(eq(wallets.playerId, playerId)))[0];

    test("the migrator of a deploy and drizzle-kit find each other's migrations", async () => {
      expect(await countPendingMigrations(db)).toBe(0);
      const journal = () => db.execute(sql`select * from drizzle.__drizzle_migrations order by id`);
      const before = await journal();
      await migrateDatabase(real);
      const folder = fileURLToPath(new URL("../../../../packages/db", import.meta.url));
      const config = join(mkdtempSync(join(tmpdir(), "drizzle-kit-")), "config.json");
      const dbCredentials = { url: real.connectionString };
      writeFileSync(
        config,
        JSON.stringify({ dialect: "postgresql", out: "./migrations", dbCredentials }),
      );
      const { status, stderr } = spawnSync(
        process.execPath,
        [join(folder, "node_modules/drizzle-kit/bin.cjs"), "migrate", `--config=${config}`],
        { cwd: folder, encoding: "utf8" },
      );
      expect(status, stderr).toBe(0);
      expect([...(await journal())]).toEqual([...before]);
    });

    test("two transactions that read and change the same really conflict, and one runs again", async () => {
      const playerId = await addPlayer();
      let attempts = 0;
      let waiting = 0;
      let open = () => {};
      const bothHaveRead = new Promise<void>((resolve) => {
        open = resolve;
      });
      const book = (name: string) =>
        inTransaction(db, async (tx) => {
          attempts++;
          const [profile] = await tx.select().from(profiles).where(eq(profiles.id, playerId));
          if (++waiting === 2) open();
          await bothHaveRead;
          const displayName = `${profile?.displayName}${name}`;
          await tx.update(profiles).set({ displayName }).where(eq(profiles.id, playerId));
        });
      await db.update(profiles).set({ displayName: "-" }).where(eq(profiles.id, playerId));
      await Promise.all([book("A"), book("B")]);
      expect(attempts).toBe(3);
      const [profile] = await db.select().from(profiles).where(eq(profiles.id, playerId));
      // Without the repetition, one of the two changes would be lost.
      expect(["-AB", "-BA"]).toContain(profile?.displayName);
    });

    test("of two purchases with money for one, one is paid and the other refused", async () => {
      for (let round = 0; round < 5; round++) {
        const playerId = await addPlayer();
        await economy.claimDailyReward(playerId, Date.UTC(2027, 0, 1));
        const products = [PRODUCT, "table.velvet"];
        const results = await atOnce(2, (index) =>
          economy.buyProduct({
            playerId,
            purchaseId: `p${index}`,
            productId: products[index] as string,
          }),
        );
        expect(failuresOf(results)).toEqual([
          expect.objectContaining({ code: "insufficientFunds" }),
        ]);
        expect(await walletOf(playerId)).toMatchObject({ coins: DAY_1 - 20 });
        expect(await entriesOf(playerId)).toHaveLength(2);
      }
    });

    test("the same purchase sent many times at once is paid once, and always answered the same", async () => {
      const playerId = await addPlayer();
      await economy.claimDailyReward(playerId, Date.UTC(2027, 0, 1));
      const results = valuesOf(
        await atOnce(5, () =>
          economy.buyProduct({ playerId, purchaseId: "same", productId: PRODUCT }),
        ),
      );
      expect(results.filter(({ isNew }) => isNew)).toHaveLength(1);
      for (const { event } of results) expect(event).toEqual(results[0]?.event);
      expect(await walletOf(playerId)).toMatchObject({ coins: DAY_1 - 20 });
      const items = await db.select().from(inventory).where(eq(inventory.playerId, playerId));
      expect(items).toEqual([expect.objectContaining({ itemId: PRODUCT, quantity: 1 })]);
    });

    test("many rewards at once for one player are all paid, one after the other", async () => {
      const playerId = await addPlayer();
      await addDeals(1);
      const opponentId = await addPlayer();
      const matchIds = Array.from({ length: 8 }, () => randomUUID());
      for (const matchId of matchIds) {
        await services.store.matchStarted(await startOf(matchId, [playerId, opponentId]));
      }
      valuesOf(
        await atOnce(matchIds.length, (index) =>
          economy.grantReward({
            playerId,
            reason: "matchPlayed",
            rewardId: "friend.single.win",
            matchId: matchIds[index] as string,
          }),
        ),
      );
      const entries = await entriesOf(playerId);
      // Each one was calculated from the one before.
      expect(entries.map(({ xpAfter }) => xpAfter)).toEqual(matchIds.map((_, i) => 20 * (i + 1)));
      expect(await walletOf(playerId)).toMatchObject({ xp: 20 * matchIds.length });
    });

    test("many first logins at once make one profile and one wallet", async () => {
      const playerId = await addUser();
      const found = valuesOf(
        await atOnce(10, () => createPostgresProfiles(db).findOrCreate(playerId)),
      );
      expect(new Set(found.map((profile) => profile?.displayName)).size).toBe(1);
      expect(await db.select().from(profiles).where(eq(profiles.id, playerId))).toHaveLength(1);
      expect(await walletOf(playerId)).toMatchObject({ coins: 0, gems: 0, xp: 0 });
    });

    test("of two name changes at once only one counts, and repeating it is no second one", async () => {
      const store = createPostgresProfiles(db);
      const [one, two] = [await addPlayer(), await addPlayer()];
      const names = ["Anna", "Berta"];
      const different = valuesOf(
        await atOnce(2, (index) => store.changeName(one, names[index] as string)),
      );
      expect(different.toSorted()).toEqual([false, true]);
      const winner = names[different.indexOf(true)];
      expect(await store.find(one)).toEqual({ displayName: winner, canChangeName: false });
      expect(valuesOf(await atOnce(2, () => store.changeName(two, "Clara")))).toEqual([true, true]);
    });

    test("many matches that take a deal at once all get one, and no use is lost", async () => {
      await db.update(deals).set({ retired: true });
      await addDeals(20);
      const source = createPostgresDeals(db);
      const taken = valuesOf(await atOnce(60, () => source.take([])));
      const rows = await db.select().from(deals).where(eq(deals.retired, false));
      for (const { id, useCount } of rows) {
        expect(useCount).toBe(taken.filter(({ dealId }) => dealId === id).length);
      }
      expect(rows.reduce((total, { useCount }) => total + useCount, 0)).toBe(60);
    });

    test("matches that are saved at once do not disturb each other", async () => {
      await addDeals(1);
      const players = [await addPlayer(), await addPlayer()];
      const matchIds = Array.from({ length: 8 }, () => randomUUID());
      const { store } = services;
      valuesOf(
        await atOnce(matchIds.length, async (index) => {
          const matchId = matchIds[index] as string;
          await store.matchStarted(await startOf(matchId, players));
          for (let seq = 0; seq < 5; seq++) {
            const move = { type: "draw" } as const;
            await store.moveAccepted({
              matchId,
              playerId: players[index % 2] as string,
              seq,
              move,
              playedAt: Date.UTC(2027, 0, 1, 0, 0, seq),
            });
          }
          await store.matchEnded({
            matchId,
            winnerId: players[index % 2] as string,
            reason: "cleared",
            endedAt: Date.UTC(2027, 0, 1, 0, 1),
          });
        }),
      );
      for (const [index, matchId] of matchIds.entries()) {
        const [match] = await db.select().from(matches).where(eq(matches.id, matchId));
        expect(match).toMatchObject({ endReason: "cleared" });
        const seats = await db
          .select()
          .from(matchPlayers)
          .where(eq(matchPlayers.matchId, matchId))
          .orderBy(matchPlayers.seat);
        expect(seats.map(({ result }) => result)).toEqual(
          index % 2 === 0 ? ["win", "loss"] : ["loss", "win"],
        );
        const moves = await db.select().from(matchMoves).where(eq(matchMoves.matchId, matchId));
        expect(moves).toHaveLength(5);
      }
    });

    async function startOf(
      matchId: string,
      playerIds: readonly string[],
    ): Promise<MatchStartRecord> {
      const [deal] = await db.select({ id: deals.id }).from(deals).limit(1);
      return {
        matchId,
        mode: "friend",
        format: "single",
        seriesId: null,
        gameNumber: null,
        playerIds,
        dealId: deal?.id as string,
        transform: { swapRedSuits: false, swapBlackSuits: true, swapColors: false },
        startsAt: Date.UTC(2027, 0, 1),
        endsAt: null,
      };
    }
  },
  60_000,
);
