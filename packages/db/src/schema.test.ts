import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  type CosmeticSlot,
  type EconomyEvent,
  MATCH_FORMATS,
  type MatchEndMessage,
  type MatchFormat,
  type MatchMode,
  type RewardReason,
  type SeriesState,
} from "@solitaire-clash/shared";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, expectTypeOf, test } from "vitest";
import { createDatabase } from "./client.ts";
import * as schema from "./schema.ts";
import { createTestDatabase, failure } from "./test-database.ts";

const {
  deals,
  equippedCosmetics,
  friends,
  invites,
  ledger,
  matches,
  matchMoves,
  matchPlayers,
  profiles,
  ratings,
  seasons,
  series,
} = schema;

let t: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);

const GLICKO = { rating: 1500, deviation: 200, volatility: 0.06 };

test("the migrations match the schema", async () => {
  const read = (name: string) =>
    JSON.parse(readFileSync(new URL(`../migrations/meta/${name}`, import.meta.url), "utf8"));
  const last = read("_journal.json").entries.at(-1).tag.slice(0, 4);
  const current = generateDrizzleJson(schema, undefined, undefined, "snake_case");
  expect(await generateMigration(read(`${last}_snapshot.json`), current)).toEqual([]);
}, 60_000);

test("the enums match the contract", () => {
  type Values<T extends { enumValues: readonly unknown[] }> = T["enumValues"][number];
  expectTypeOf<Values<typeof schema.matchMode>>().toEqualTypeOf<MatchMode>();
  expectTypeOf<Values<typeof schema.matchFormat>>().toEqualTypeOf<MatchFormat>();
  expectTypeOf<Values<typeof schema.cosmeticSlot>>().toEqualTypeOf<CosmeticSlot>();
  expectTypeOf<Values<typeof schema.seriesEndReason>>().toEqualTypeOf<
    // An aborted series is stored without an end, like an aborted match.
    Exclude<NonNullable<SeriesState["result"]>["reason"], "aborted">
  >();
  expectTypeOf<Values<typeof schema.matchEndReason>>().toEqualTypeOf<
    // An aborted match is stored without an end.
    Exclude<MatchEndMessage["reason"], "aborted">
  >();
  expectTypeOf<Values<typeof schema.ledgerType>>().toEqualTypeOf<EconomyEvent["type"]>();
  expectTypeOf<Values<typeof schema.rewardReason>>().toEqualTypeOf<RewardReason>();
});

test("createDatabase does not connect before the first query", async () => {
  const db = createDatabase({ connectionString: "postgresql://user@localhost:1/none" });
  expect(db.select().from(profiles).toSQL().sql).toContain('"display_name"');
  await db.$client.end();
});

describe("Supabase's public API", () => {
  test("row level security is on for every table, without policies", async () => {
    const tables = await t.client.query<{ name: string; kind: string; rls: boolean }>(
      `select relname as name, relkind as kind, relrowsecurity as rls
       from pg_class where relnamespace = 'public'::regnamespace
       and relkind in ('r', 'p', 'v', 'm', 'f')`,
    );
    expect(tables.rows.length).toBeGreaterThanOrEqual(14);
    // Views and foreign tables would bypass row level security, so only plain tables are allowed.
    expect(tables.rows.filter((table) => table.kind !== "r" || !table.rls)).toEqual([]);
    expect((await t.client.query("select * from pg_policies")).rows).toEqual([]);
  });

  test("no tables outside the public schema except the migration log", async () => {
    const result = await t.client.query(
      `select schemaname || '.' || tablename as name from pg_tables
       where schemaname not in ('public', 'auth', 'pg_catalog', 'information_schema')`,
    );
    expect(result.rows).toEqual([{ name: "drizzle.__drizzle_migrations" }]);
  });

  test("every function is a trigger function, which the API cannot call", async () => {
    const result = await t.client.query(
      `select proname from pg_proc where pronamespace = 'public'::regnamespace
       and prorettype <> 'trigger'::regtype
       and not exists (select from pg_depend where objid = pg_proc.oid and deptype = 'e')`,
    );
    expect(result.rows).toEqual([]);
  });

  test.each(["anon", "authenticated"])("%s can neither read nor write", async (role) => {
    await t.addMatch(await t.addPlayer());
    const tables = await t.client.query<{ name: string }>(
      "select tablename as name from pg_tables where schemaname = 'public'",
    );
    await t.client.exec(`set role ${role}`);
    try {
      for (const { name } of tables.rows) {
        expect((await t.client.query(`select * from "${name}"`)).rows, name).toEqual([]);
      }
      const insert = `insert into deals (seed, draw_count, difficulty, solution_length)
        values ('${"a".repeat(64)}', 1, 1, 1)`;
      expect(await failure(t.client.query(insert))).toBe("42501");
      expect((await t.client.query("update deals set retired = true")).affectedRows).toBe(0);
      expect((await t.client.query("delete from profiles")).affectedRows).toBe(0);
    } finally {
      await t.client.exec("reset role");
    }
  });
});

describe("profiles and ratings", () => {
  test("a profile needs an auth user and a name", async () => {
    const orphan = { id: randomUUID(), displayName: "Nobody" };
    expect(await failure(t.db.insert(profiles).values(orphan))).toBe("profiles_id_users_id_fk");
    const id = await t.addPlayer();
    const rename = t.db.update(profiles).set({ displayName: "  " }).where(eq(profiles.id, id));
    expect(await failure(rename)).toBe("profiles_display_name_not_blank");
  });

  test("the name can be changed once, and that cannot be undone", async () => {
    const [id, other] = [await t.addPlayer(), await t.addPlayer()];
    const update = (values: Partial<typeof profiles.$inferInsert>) =>
      t.db.update(profiles).set(values).where(eq(profiles.id, id));
    const nameChangedAt = new Date();
    await update({ displayName: "Anna", nameChangedAt });
    const refused = "23001";
    expect(await failure(update({ displayName: "Berta" }))).toBe(refused);
    expect(await failure(update({ displayName: "Berta", nameChangedAt: new Date(0) }))).toBe(
      refused,
    );
    expect(await failure(update({ nameChangedAt: null }))).toBe(refused);
    // What stays the same may be written again, and other players are not affected.
    await update({ displayName: "Anna", nameChangedAt });
    await t.db.update(profiles).set({ displayName: "Anna" }).where(eq(profiles.id, other));
    const [stored] = await t.db.select().from(profiles).where(eq(profiles.id, id));
    expect(stored).toMatchObject({ displayName: "Anna", nameChangedAt });
  });

  test("one rating per player and mode", async () => {
    const playerId = await t.addPlayer();
    await t.db.insert(ratings).values([
      { playerId, mode: "ranked", ...GLICKO },
      { playerId, mode: "bestOf3", ...GLICKO },
    ]);
    const again = t.db.insert(ratings).values({ playerId, mode: "ranked", ...GLICKO });
    expect(await failure(again)).toBe("ratings_player_id_mode_pk");
  });

  test.each([
    ["ratings_rating_finite", { rating: Number.NaN }],
    ["ratings_deviation_positive", { deviation: 0 }],
    ["ratings_deviation_positive", { deviation: Number.NaN }],
    ["ratings_volatility_positive", { volatility: Number.POSITIVE_INFINITY }],
    ["ratings_games_played_not_negative", { gamesPlayed: -1 }],
  ])("%s rejects %o", async (constraint, change) => {
    const row = { playerId: await t.addPlayer(), mode: "ranked" as const, ...GLICKO };
    expect(await failure(t.db.insert(ratings).values({ ...row, ...change }))).toBe(constraint);
  });
});

describe("deals", () => {
  const deal = { drawCount: 1 as const, difficulty: 1, solutionLength: 90 };

  test("a seed is stored once per draw count", async () => {
    const seed = "b".repeat(64);
    await t.db.insert(deals).values([
      { ...deal, seed },
      { ...deal, seed, drawCount: 3 },
    ]);
    const again = t.db.insert(deals).values({ ...deal, seed });
    expect(await failure(again)).toBe("deals_seed_draw_count_unique");
  });

  test.each([
    ["deals_seed_format", { seed: "B".repeat(64) }],
    ["deals_seed_format", { seed: "b".repeat(63) }],
    ["deals_draw_count_valid", { drawCount: 2 as 1 }],
    ["deals_difficulty_finite", { difficulty: Number.NaN }],
    ["deals_solution_length_positive", { solutionLength: 0 }],
    ["deals_use_count_not_negative", { useCount: -1 }],
  ])("%s rejects %o", async (constraint, change) => {
    const row = { ...deal, seed: "c".repeat(64), ...change };
    expect(await failure(t.db.insert(deals).values(row))).toBe(constraint);
  });

  test("a used deal cannot be deleted", async () => {
    const matchId = await t.addMatch();
    const [match] = await t.db.select().from(matches).where(eq(matches.id, matchId));
    const remove = t.db.delete(deals).where(eq(deals.id, match?.dealId as string));
    expect(await failure(remove)).toBe("matches_deal_id_deals_id_fk");
  });
});

describe("matches", () => {
  test("stores a draw, and at most one winner", async () => {
    const matchId = await t.addMatch(await t.addPlayer(), await t.addPlayer());
    const everyone = eq(matchPlayers.matchId, matchId);
    await t.db.update(matchPlayers).set({ result: "draw" }).where(everyone);
    const twoWinners = t.db.update(matchPlayers).set({ result: "win" }).where(everyone);
    expect(await failure(twoWinners)).toBe("match_players_one_winner");
  });

  test("a player joins a match once", async () => {
    const player = await t.addPlayer();
    expect(await failure(t.addMatch(player, player))).toBe("match_players_player_once");
  });

  test("a match ends with a reason, and only Arcade has coin tables", async () => {
    const matchId = await t.addMatch();
    const change = (values: Partial<typeof matches.$inferInsert>) =>
      t.db.update(matches).set(values).where(eq(matches.id, matchId));
    expect(await failure(change({ endedAt: new Date() }))).toBe("matches_ended_with_reason");
    expect(await failure(change({ mode: "ranked", tableId: "vienna" }))).toBe(
      "matches_table_only_in_arcade",
    );
    await change({ endedAt: new Date(), endReason: "timeout" });
  });

  test("rating before and after are stored together", async () => {
    const matchId = await t.addMatch(await t.addPlayer());
    const half = t.db
      .update(matchPlayers)
      .set({ ratingBefore: 1500 })
      .where(eq(matchPlayers.matchId, matchId));
    expect(await failure(half)).toBe("match_players_rating_pair");
  });

  test("one move per match, player and seq", async () => {
    const matchId = await t.addMatch(await t.addPlayer(), await t.addPlayer());
    const playedAt = new Date("2026-12-20T12:00:00.123Z");
    const move = { matchId, seat: 0, seq: 0, move: { type: "draw" } as const, playedAt };
    await t.db.insert(matchMoves).values([move, { ...move, seat: 1 }, { ...move, seq: 1 }]);
    expect(await failure(t.db.insert(matchMoves).values(move))).toBe(
      "match_moves_match_id_seat_seq_pk",
    );
    const stranger = t.db.insert(matchMoves).values({ ...move, seat: 2 });
    expect(await failure(stranger)).toBe("match_moves_match_player_fk");
    const stored = await t.db.select().from(matchMoves).where(eq(matchMoves.matchId, matchId));
    expect(stored).toContainEqual(move);
  });
});

describe("formats and series", () => {
  test("the checks on matches fit the formats in the contract", () => {
    const withSeries = Object.entries(MATCH_FORMATS).filter(([, rules]) => rules.maxGames > 1);
    // If this fails, the checks on `matches` that name "bestOf3" and 3 games must change too.
    expect(withSeries).toEqual([["bestOf3", expect.objectContaining({ maxGames: 3 })]]);
  });

  test("every match needs a format", async () => {
    const { format: _, ...match } = {
      mode: "friend" as const,
      format: "single" as const,
      dealId: await t.addDeal(),
      swapRedSuits: false,
      swapBlackSuits: false,
      swapColors: false,
      startsAt: new Date(),
    };
    const withoutFormat = t.db.insert(matches).values(match as typeof matches.$inferInsert);
    expect(await failure(withoutFormat)).toBe("23502");
    await t.db.insert(matches).values({ ...match, format: "timeLimit" });
  });

  test("a series has games 1 to 3, each once", async () => {
    const seriesId = await t.addSeries();
    for (const gameNumber of [1, 2, 3]) await t.addGame(seriesId, gameNumber);
    expect(await failure(t.addGame(seriesId, 2))).toBe("matches_game_once_per_series");
    expect(await failure(t.addGame(seriesId, 0))).toBe("matches_game_number_valid");
    expect(await failure(t.addGame(seriesId, 4))).toBe("matches_game_number_valid");
    await t.addGame(await t.addSeries(), 2);
  });

  test("a match has a series and game number exactly when its format has several games", async () => {
    const seriesId = await t.addSeries();
    const matchId = await t.addMatch();
    const change = (values: Partial<typeof matches.$inferInsert>) =>
      t.db.update(matches).set(values).where(eq(matches.id, matchId));
    for (const format of ["single", "timeLimit"] as const) {
      expect(await failure(change({ format, seriesId, gameNumber: 1 }))).toBe(
        "matches_series_for_format",
      );
    }
    expect(await failure(change({ format: "bestOf3" }))).toBe("matches_series_for_format");
    expect(await failure(change({ gameNumber: 1 }))).toBe("matches_series_with_game_number");
    expect(await failure(change({ format: "bestOf3", seriesId }))).toBe(
      "matches_series_with_game_number",
    );
    expect(await failure(t.addGame(randomUUID(), 1))).toBe("matches_series_id_series_id_fk");
    await change({ format: "bestOf3", seriesId, gameNumber: 1 });
    const remove = t.db.delete(series).where(eq(series.id, seriesId));
    expect(await failure(remove)).toBe("matches_series_id_series_id_fk");
  });

  const endedAt = new Date();
  test.each([
    { endedAt, endReason: "wins", winnerSeat: 0 },
    { endedAt, endReason: "forfeit", winnerSeat: 1 },
    { endedAt, endReason: "gamesPlayed", winnerSeat: 1 },
    { endedAt, endReason: "gamesPlayed", winnerSeat: null },
  ] as const)("stores the result %o", async (result) => {
    const id = await t.addSeries();
    await t.db.update(series).set(result).where(eq(series.id, id));
    expect(await t.db.select().from(series).where(eq(series.id, id))).toEqual([{ id, ...result }]);
  });

  test.each([
    ["series_ended_with_reason", { endedAt }],
    ["series_ended_with_reason", { endReason: "gamesPlayed" }],
    ["series_winner_with_reason", { winnerSeat: 0 }],
    ["series_winner_seat_valid", { endedAt, endReason: "wins", winnerSeat: 2 }],
    ["series_winner_seat_valid", { endedAt, endReason: "wins", winnerSeat: -1 }],
    ["series_draw_only_after_all_games", { endedAt, endReason: "wins" }],
    ["series_draw_only_after_all_games", { endedAt, endReason: "forfeit" }],
  ] as const)("%s rejects %o", async (constraint, result) => {
    expect(await failure(t.db.insert(series).values(result))).toBe(constraint);
  });

  test("players keep their seats in a series", async () => {
    const [a, b, stranger] = [await t.addPlayer(), await t.addPlayer(), await t.addPlayer()];
    const seriesId = await t.addSeries();
    await t.addGame(seriesId, 1, a, b);
    const second = await t.addGame(seriesId, 2, a, b);
    const third = await t.addGame(seriesId, 3);
    const seats = (...playerIds: string[]) =>
      t.db
        .insert(matchPlayers)
        .values(playerIds.map((playerId, seat) => ({ matchId: third, seat, playerId })));
    expect(await failure(seats(b, a))).toBe("match_players_series_seat");
    expect(await failure(seats(a, stranger))).toBe("match_players_series_seat");
    const replace = t.db
      .update(matchPlayers)
      .set({ playerId: stranger })
      .where(and(eq(matchPlayers.matchId, second), eq(matchPlayers.seat, 1)));
    expect(await failure(replace)).toBe("match_players_series_seat");
    await seats(a, b);
    // Another series, or no series, is free to seat them the other way round.
    await t.addGame(await t.addSeries(), 1, b, a);
    await t.addMatch(b, a);
  });
});

describe("friends, invites and seasons", () => {
  test("a friendship is stored once, whoever comes first", async () => {
    const [playerA, playerB] = [await t.addPlayer(), await t.addPlayer()].sort() as [
      string,
      string,
    ];
    await t.db.insert(friends).values({ playerA, playerB });
    expect(await failure(t.db.insert(friends).values({ playerA, playerB }))).toBe(
      "friends_player_a_player_b_pk",
    );
    const reversed = { playerA: playerB, playerB: playerA };
    expect(await failure(t.db.insert(friends).values(reversed))).toBe("friends_ordered");
  });

  test("players cannot accept their own invite", async () => {
    const inviterId = await t.addPlayer();
    const own = { code: randomUUID(), inviterId, acceptedBy: inviterId, acceptedAt: new Date() };
    expect(await failure(t.db.insert(invites).values(own))).toBe("invites_not_self");
  });

  test("seasons follow each other without overlap", async () => {
    const season = (name: string, startsAt: string, endsAt: string) =>
      t.db.insert(seasons).values({ name, startsAt: new Date(startsAt), endsAt: new Date(endsAt) });
    await season("One", "2027-01-01", "2027-02-15");
    await season("Two", "2027-02-15", "2027-04-01");
    expect(await failure(season("Three", "2027-03-31", "2027-05-01"))).toBe("seasons_no_overlap");
    expect(await failure(season("Four", "2028-02-01", "2028-01-01"))).toBe(
      "seasons_end_after_start",
    );
  });
});

test("deleting the auth user removes the player and keeps the opponent's history", async () => {
  const deleted = await t.addPlayer();
  const opponent = await t.addPlayer();

  const matchId = await t.addMatch(deleted, opponent);
  const move = { matchId, seq: 0, move: { type: "draw" } as const, playedAt: new Date() };
  await t.db.insert(matchMoves).values([
    { ...move, seat: 0 },
    { ...move, seat: 1 },
  ]);
  await t.db.insert(ratings).values({ playerId: deleted, mode: "ranked", ...GLICKO });
  await t.reward(deleted, { coins: 10, items: [{ itemId: "diamond", quantity: 1 }] });
  const [entry] = await t.db.select().from(ledger).where(eq(ledger.playerId, deleted));
  await t.db
    .insert(equippedCosmetics)
    .values({ playerId: deleted, slot: "cardBack", itemId: "diamond" });
  const [playerA, playerB] = [deleted, opponent].sort() as [string, string];
  await t.db.insert(friends).values({ playerA, playerB });
  const accepted = { acceptedAt: new Date(), matchId };
  await t.db.insert(invites).values([
    { ...accepted, code: `from ${deleted}`, inviterId: deleted, acceptedBy: opponent },
    { ...accepted, code: `from ${opponent}`, inviterId: opponent, acceptedBy: deleted },
  ]);

  /** The public tables with this text anywhere in a row. */
  async function tablesContaining(text: string): Promise<string[]> {
    const tables = await t.client.query<{ name: string }>(
      "select tablename as name from pg_tables where schemaname = 'public' order by tablename",
    );
    const found: string[] = [];
    for (const { name } of tables.rows) {
      const query = `select 1 from "${name}" r where position($1 in r::text) > 0`;
      if ((await t.client.query(query, [text])).rows.length > 0) found.push(name);
    }
    return found;
  }
  expect(await tablesContaining(deleted)).toEqual([
    "equipped_cosmetics",
    "friends",
    "inventory",
    "invites",
    "ledger",
    "match_players",
    "profiles",
    "ratings",
    "wallets",
  ]);

  await t.deletePlayer(deleted);

  expect(await tablesContaining(deleted)).toEqual([]);

  const kept = await t.db.select().from(invites).where(eq(invites.matchId, matchId));
  expect(kept).toMatchObject([{ inviterId: opponent, acceptedBy: null }]);

  const seats = await t.db
    .select({ seat: matchPlayers.seat, playerId: matchPlayers.playerId })
    .from(matchPlayers)
    .where(eq(matchPlayers.matchId, matchId))
    .orderBy(matchPlayers.seat);
  expect(seats).toEqual([
    { seat: 0, playerId: null },
    { seat: 1, playerId: opponent },
  ]);
  expect(await t.db.$count(matchMoves, eq(matchMoves.matchId, matchId))).toBe(2);

  const booked = await t.db
    .select()
    .from(ledger)
    .where(eq(ledger.id, entry?.id as string));
  expect(booked).toEqual([{ ...entry, playerId: null }]);

  // Both accounts of a match can be deleted.
  await t.client.query("delete from auth.users where id = $1", [opponent]);
  expect(await t.db.$count(matchPlayers, eq(matchPlayers.matchId, matchId))).toBe(2);
});

test("the result of a series survives when both accounts are deleted", async () => {
  const [winner, loser] = [await t.addPlayer(), await t.addPlayer()];
  const seriesId = await t.addSeries();
  for (const gameNumber of [1, 2]) {
    const matchId = await t.addGame(seriesId, gameNumber, loser, winner);
    for (const [seat, result] of [
      [0, "loss"],
      [1, "win"],
    ] as const) {
      await t.db
        .update(matchPlayers)
        .set({ result })
        .where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.seat, seat)));
    }
  }
  const result = { endedAt: new Date(), endReason: "wins", winnerSeat: 1 } as const;
  await t.db.update(series).set(result).where(eq(series.id, seriesId));

  const seats = () =>
    t.db
      .select({
        gameNumber: matches.gameNumber,
        seat: matchPlayers.seat,
        playerId: matchPlayers.playerId,
        result: matchPlayers.result,
      })
      .from(matchPlayers)
      .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
      .where(eq(matches.seriesId, seriesId))
      .orderBy(matches.gameNumber, matchPlayers.seat);
  const expected = (loserId: string | null, winnerId: string | null) =>
    [1, 2].flatMap((gameNumber) => [
      { gameNumber, seat: 0, playerId: loserId, result: "loss" },
      { gameNumber, seat: 1, playerId: winnerId, result: "win" },
    ]);

  await t.deletePlayer(winner);
  expect(await seats()).toEqual(expected(loser, null));
  await t.deletePlayer(loser);
  expect(await seats()).toEqual(expected(null, null));
  const stored = await t.db.select().from(series).where(eq(series.id, seriesId));
  expect(stored).toEqual([{ id: seriesId, ...result }]);
});
