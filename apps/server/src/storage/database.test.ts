import { type AddressInfo, createServer, type Socket } from "node:net";
import { inspect } from "node:util";
import { createDatabase, type Database, deals, profiles, sql } from "@solitaire-clash/db";
import { createTestDatabase } from "@solitaire-clash/db/test-database";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { EconomyError, isTemporary } from "../economy/index.ts";
import { inTransaction, StorageError, safely } from "./database.ts";
import { postgresError, type TestDatabase } from "./test-helpers.ts";

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);
afterAll(() => t.client.close());

const SEED = "5eed".repeat(16);
const deal = { seed: SEED, drawCount: 1, difficulty: 1, solutionLength: 100 } as const;

/** Makes Postgres itself send an error with this code. */
const raise = (tx: Database, code: string) =>
  tx.execute(sql.raw(`do $$ begin raise exception 'x' using errcode = '${code}'; end $$`));

describe("inTransaction", () => {
  test("is serializable", async () => {
    const level = await inTransaction(t.db, async (tx) => {
      const id = await tx
        .select({ level: sql`current_setting('transaction_isolation')` })
        .from(sql`(values (1)) as one`);
      return id[0]?.level;
    });
    expect(level).toBe("serializable");
  });

  test.each(["40001", "40P01"])(
    "runs again after the error %s, and undoes the lost run",
    async (code) => {
      const playerId = await t.addPlayer();
      let runs = 0;
      const result = await inTransaction(t.db, async (tx) => {
        runs++;
        await tx
          .update(profiles)
          .set({ displayName: `run ${runs}` })
          .where(sql`id = ${playerId}`);
        if (runs < 4) await raise(tx, code);
        return runs;
      });
      expect(result).toBe(4);
      const names = await t.db.select().from(profiles).where(sql`id = ${playerId}`);
      expect(names).toMatchObject([{ displayName: "run 4" }]);
    },
  );

  test("runs again if only the commit fails", async () => {
    let commits = 0;
    const db = {
      transaction: (work, config) =>
        t.db.transaction(async (tx) => {
          const result = await work(tx);
          // Not wrapped by Drizzle, because no query failed.
          if (++commits === 1) throw postgresError("40001");
          return result;
        }, config),
    } as Pick<Database, "transaction"> as Database;
    expect(await inTransaction(db, async () => "done")).toBe("done");
    expect(commits).toBe(2);
  });

  test("runs again after a unique violation only if a race can cause it", async () => {
    const insertTwice = (constraints: readonly string[]) => {
      let runs = 0;
      const result = inTransaction(
        t.db,
        async (tx) => {
          if (++runs === 1) await tx.insert(deals).values([deal, deal]);
        },
        constraints,
      );
      return { result, runs: () => runs };
    };
    const race = insertTwice(["deals_seed_draw_count_unique"]);
    await race.result;
    expect(race.runs()).toBe(2);
    const bug = insertTwice(["other"]);
    await expect(bug.result).rejects.toMatchObject({
      name: "StorageError",
      code: "23505",
      constraint: "deals_seed_draw_count_unique",
    });
    expect(bug.runs()).toBe(1);
  });

  test("gives up when it loses every time", async () => {
    let runs = 0;
    const hopeless = inTransaction(t.db, async (tx) => {
      runs++;
      await raise(tx, "40001");
    });
    await expect(hopeless).rejects.toMatchObject({ name: "StorageError", code: "40001" });
    expect(runs).toBe(10);
  });

  test.each([
    new EconomyError("insufficientFunds", "Not enough coins", "anna"),
    new EconomyError("conflict", "Used before"),
    new Error("a bug"),
  ])("passes on %s unchanged, without another run", async (error) => {
    let runs = 0;
    const failing = inTransaction(t.db, async () => {
      runs++;
      throw error;
    });
    await expect(failing).rejects.toBe(error);
    expect(runs).toBe(1);
  });
});

describe("isTemporary", () => {
  test.each([
    "CONNECTION_CLOSED",
    "CONNECTION_DESTROYED",
    "CONNECT_TIMEOUT",
    "QUERY_TIMEOUT",
    "ECONNREFUSED",
    "ECONNRESET",
    "08006",
    "57P01",
    "57P03",
    "53300",
  ])("recognizes the lost connection %s, which is not repeated here", async (code) => {
    let runs = 0;
    const error = await inTransaction(t.db, async () => {
      runs++;
      throw postgresError(code);
    }).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(StorageError);
    expect(isTemporary(error)).toBe(true);
    expect(runs).toBe(1);
  });

  test.each([
    postgresError("23505", "matches_pkey"),
    postgresError("40001"),
    postgresError("XX000"),
    // Our own server closed the connections, so they do not come back.
    postgresError("CONNECTION_ENDED"),
    new EconomyError("insufficientFunds", "Not enough coins"),
    new Error("a bug"),
  ])("does not take %s for one", async (failure) => {
    const error = await safely(() => Promise.reject(failure)).catch((error: unknown) => error);
    expect(isTemporary(error)).toBe(false);
  });
});

test("a pooler without free connections is temporary", async () => {
  const full = Object.assign(postgresError("XX000"), { severity: "FATAL" });
  const error = await safely(() => Promise.reject(full)).catch((error: unknown) => error);
  expect(isTemporary(error)).toBe(true);
});

test("connections that went silent are given up, and new ones are opened", async () => {
  let opened = 0;
  const sockets = new Set<Socket>();
  // Accepts every login, and never answers a query.
  const silent = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.once("data", (start) => {
      // Asking to cancel a query starts with this number instead of the protocol's version.
      if (start.readUInt32BE(4) === 80877102) return;
      opened++;
      socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]));
    });
  });
  await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
  const { port } = silent.address() as AddressInfo;
  const db = createDatabase({
    connectionString: `postgres://someone:secret@127.0.0.1:${port}/clash?sslmode=disable`,
  });
  try {
    for (const round of [1, 2]) {
      const attempts = Array.from({ length: 10 }, (_, index) =>
        (index % 2 === 0
          ? inTransaction(db, async () => {})
          : safely(() => db.select().from(deals))
        ).catch((error: unknown) => error),
      );
      for (const error of await Promise.all(attempts)) {
        expect(error).toMatchObject({ name: "StorageError", isTemporary: true });
        expect(["QUERY_TIMEOUT", "CONNECTION_DESTROYED"]).toContain((error as StorageError).code);
      }
      expect(opened).toBeGreaterThan((round - 1) * 10);
    }
  } finally {
    await db.$client.end({ timeout: 0 });
    for (const socket of sockets) socket.destroy();
    silent.close();
  }
}, 60_000);

describe("errors never show the values of a query", () => {
  /** Everything that a log could show, hidden properties included. */
  const everythingIn = (error: unknown) =>
    inspect(error, { showHidden: true, depth: Number.POSITIVE_INFINITY }) + JSON.stringify(error);
  const errorOf = (failing: Promise<unknown>) =>
    failing.then(
      () => expect.unreachable(),
      (error: unknown) => error,
    );
  const insertWrong = (db: Database) => db.insert(deals).values({ ...deal, solutionLength: 0 });
  const insertTwice = (db: Database) => db.insert(deals).values([deal, deal]);

  test("the errors of Drizzle do, so they must not get out", async () => {
    expect(everythingIn(await errorOf(insertWrong(t.db).execute()))).toContain(SEED);
  });

  test.each([
    ["a rejected row", insertWrong, "deals_solution_length_positive"],
    ["a duplicate", insertTwice, "deals_seed_draw_count_unique"],
  ])("%s", async (_, query, constraint) => {
    for (const error of [
      await errorOf(safely(() => query(t.db))),
      await errorOf(inTransaction(t.db, async (tx) => void (await query(tx)))),
    ]) {
      expect(error).toBeInstanceOf(StorageError);
      expect(error).toMatchObject({ constraint });
      expect(everythingIn(error)).not.toContain(SEED.slice(0, 8));
    }
  });

  test("nor the address of a database that cannot be reached", async () => {
    // Nothing listens on port 1.
    const db = createDatabase({ connectionString: "postgres://someone:secret@127.0.0.1:1/clash" });
    for (const error of [
      await errorOf(safely(() => insertWrong(db))),
      await errorOf(inTransaction(db, async (tx) => void (await insertWrong(tx)))),
    ]) {
      expect(error).toBeInstanceOf(StorageError);
      expect(error).toMatchObject({ code: "ECONNREFUSED" });
      expect(everythingIn(error)).not.toMatch(/127\.0\.0\.1|secret/);
    }
    await db.$client.end();
  });

  test("nor the name of a server with a wrong certificate", async () => {
    const wrong = Object.assign(new Error("Hostname/IP does not match: db.example"), {
      code: "ERR_TLS_CERT_ALTNAME_INVALID",
      host: "db.example",
    });
    const error = await errorOf(safely(() => Promise.reject(wrong)));
    expect(error).toMatchObject({ name: "StorageError", isTemporary: false });
    expect(everythingIn(error)).not.toContain("db.example");
  });

  test("nor the address when the connection breaks while a transaction ends", async () => {
    // What postgres.js throws then.
    const lost = Object.assign(new Error("write CONNECTION_CLOSED db.example:5432"), {
      code: "CONNECTION_CLOSED",
      errno: "CONNECTION_CLOSED",
      address: "db.example",
      port: 5432,
    });
    const db = { transaction: () => Promise.reject(lost) } as Pick<
      Database,
      "transaction"
    > as Database;
    const error = await errorOf(inTransaction(db, async () => {}));
    expect(error).toMatchObject({ name: "StorageError", code: "CONNECTION_CLOSED" });
    expect(everythingIn(error)).not.toContain("db.example");
  });
});
