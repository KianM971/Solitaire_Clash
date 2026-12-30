import type {
  CosmeticSlot,
  EconomyEvent,
  GameSettings,
  ItemChange,
  MatchEndMessage,
  MatchFormat,
  MatchMode,
  Move,
  RewardReason,
  SeriesState,
} from "@solitaire-clash/shared";
import { type SQL, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";

/*
 * Every table ends in `.enableRLS()` and has no policies. That closes it to Supabase's public API;
 * the game server connects as the table owner and is not affected.
 *
 * Triggers and other things Drizzle cannot express are in migrations/0001_guards.sql,
 * migrations/0004_series_seats.sql, migrations/0006_ledger_balances_checked.sql and
 * migrations/0008_name_changed_once.sql. The README explains them, and what happens to each table
 * when an account is deleted.
 */

export const matchMode = pgEnum("match_mode", [
  "ranked",
  "bestOf3",
  "casual",
  "arcade",
  "friend",
] satisfies [MatchMode, ...MatchMode[]]);

export const matchFormat = pgEnum("match_format", ["single", "bestOf3", "timeLimit"] satisfies [
  MatchFormat,
  ...MatchFormat[],
]);

/** The modes that have a rating. */
export const ratedMode = pgEnum("rated_mode", ["ranked", "bestOf3"] satisfies [
  MatchMode,
  ...MatchMode[],
]);

export const matchEndReason = pgEnum("match_end_reason", [
  "cleared",
  "timeout",
  "forfeit",
] satisfies [MatchEndMessage["reason"], ...MatchEndMessage["reason"][]]);

type SeriesEndReason = NonNullable<SeriesState["result"]>["reason"];

export const seriesEndReason = pgEnum("series_end_reason", [
  "wins",
  "gamesPlayed",
  "forfeit",
] satisfies [SeriesEndReason, ...SeriesEndReason[]]);

export const matchResult = pgEnum("match_result", ["win", "loss", "draw"]);

export const ledgerType = pgEnum("ledger_type", [
  "rewardGranted",
  "purchase",
  "entryFee",
  "payout",
] satisfies [EconomyEvent["type"], ...EconomyEvent["type"][]]);

export const rewardReason = pgEnum("reward_reason", [
  "matchPlayed",
  "quest",
  "streak",
  "levelUp",
  "rankUp",
  "season",
  "battlePass",
  "chest",
  "friendInvite",
] satisfies [RewardReason, ...RewardReason[]]);

export const cosmeticSlot = pgEnum("cosmetic_slot", ["cardBack", "table", "cardFace"] satisfies [
  CosmeticSlot,
  ...CosmeticSlot[],
]);

/** Milliseconds, like every time in the contract. */
const time = () => timestamp({ withTimezone: true, precision: 3 });

/** A whole number far beyond 32 bits, so large balances cannot overflow. */
const amount = () => bigint({ mode: "number" });

/** Rejects NaN and infinity, which Postgres would otherwise store and treat as a large number. */
const finite = (column: AnyPgColumn): SQL =>
  sql`${column} > '-Infinity' and ${column} < 'Infinity'`;

/** One per account. Deleting the Supabase auth user deletes it. Holds no email address. */
export const profiles = pgTable(
  "profiles",
  {
    id: uuid()
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    displayName: text().notNull(),
    /** When the player used the one name change. Null while the name is the automatic one. */
    nameChangedAt: time(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [check("profiles_display_name_not_blank", sql`btrim(${t.displayName}) <> ''`)],
).enableRLS();

/** Glicko-2 values. A player without a row has no rating in that mode yet. */
export const ratings = pgTable(
  "ratings",
  {
    playerId: uuid()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    mode: ratedMode().notNull(),
    rating: doublePrecision().notNull(),
    deviation: doublePrecision().notNull(),
    volatility: doublePrecision().notNull(),
    /** Below 5 the player is still in placement. */
    gamesPlayed: integer().notNull().default(0),
    updatedAt: time().notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.mode] }),
    index("ratings_leaderboard").on(t.mode, t.rating.desc()),
    check("ratings_rating_finite", finite(t.rating)),
    check("ratings_deviation_positive", sql`${t.deviation} > 0 and ${finite(t.deviation)}`),
    check("ratings_volatility_positive", sql`${t.volatility} > 0 and ${finite(t.volatility)}`),
    check("ratings_games_played_not_negative", sql`${t.gamesPlayed} >= 0`),
  ],
).enableRLS();

/** The pool of solvable deals. `seed` is secret: never send or log it. */
export const deals = pgTable(
  "deals",
  {
    id: uuid().primaryKey().defaultRandom(),
    seed: text().notNull(),
    drawCount: smallint().$type<GameSettings["drawCount"]>().notNull(),
    /** The solver's score. */
    difficulty: doublePrecision().notNull(),
    /** Moves in the solver's line. */
    solutionLength: integer().notNull(),
    useCount: integer().notNull().default(0),
    /** True once the deal was used too often. It stays, because old matches refer to it. */
    retired: boolean().notNull().default(false),
  },
  (t) => [
    unique("deals_seed_draw_count_unique").on(t.seed, t.drawCount),
    index("deals_available").on(t.drawCount, t.difficulty).where(sql`not ${t.retired}`),
    check("deals_seed_format", sql`${t.seed} ~ '^[0-9a-f]{64}$'`),
    check("deals_draw_count_valid", sql`${t.drawCount} in (1, 3)`),
    check("deals_difficulty_finite", finite(t.difficulty)),
    check("deals_solution_length_positive", sql`${t.solutionLength} > 0`),
    check("deals_use_count_not_negative", sql`${t.useCount} >= 0`),
  ],
).enableRLS();

/**
 * Several games between the same two players. Each game is a row in `matches`. An aborted series is
 * stored without an end, like an aborted match.
 */
export const series = pgTable(
  "series",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Null while the series is running. */
    endedAt: time(),
    endReason: seriesEndReason(),
    /**
     * The winner's seat, which is the same in every game. Null while the series is running, and
     * after a draw. Not the player id, so the result survives when the account is deleted.
     */
    winnerSeat: smallint(),
  },
  (t) => [
    check("series_ended_with_reason", sql`(${t.endedAt} is null) = (${t.endReason} is null)`),
    check("series_winner_seat_valid", sql`${t.winnerSeat} in (0, 1)`),
    check("series_winner_with_reason", sql`${t.winnerSeat} is null or ${t.endReason} is not null`),
    // Only a series that went through all its games can be a draw.
    check(
      "series_draw_only_after_all_games",
      sql`${t.endReason} = 'gamesPlayed' or ${t.endReason} is null or ${t.winnerSeat} is not null`,
    ),
  ],
).enableRLS();

/** One game on one deal. The deal and transform are stored here, so they are equal for everyone. */
export const matches = pgTable(
  "matches",
  {
    id: uuid().primaryKey().defaultRandom(),
    mode: matchMode().notNull(),
    format: matchFormat().notNull(),
    /** Null unless the format has more than one game. The same goes for `gameNumber`. */
    seriesId: uuid().references(() => series.id),
    /** Starts at 1. */
    gameNumber: smallint(),
    dealId: uuid()
      .notNull()
      .references(() => deals.id),
    /** With the two columns below: the match's `DealTransform`. */
    swapRedSuits: boolean().notNull(),
    swapBlackSuits: boolean().notNull(),
    swapColors: boolean().notNull(),
    /** The Arcade coin table, or null for a match without an entry fee. */
    tableId: text(),
    /** Moves are accepted from this time on. */
    startsAt: time().notNull(),
    /** When the time limit runs out. Null if the mode has none. */
    deadline: time(),
    /** When the match really ended. Null while it is running. */
    endedAt: time(),
    endReason: matchEndReason(),
  },
  (t) => [
    unique("matches_game_once_per_series").on(t.seriesId, t.gameNumber),
    check(
      "matches_series_for_format",
      sql`(${t.format} = 'bestOf3') = (${t.seriesId} is not null)`,
    ),
    check(
      "matches_series_with_game_number",
      sql`(${t.seriesId} is null) = (${t.gameNumber} is null)`,
    ),
    check("matches_game_number_valid", sql`${t.gameNumber} between 1 and 3`),
    check("matches_table_only_in_arcade", sql`${t.tableId} is null or ${t.mode} = 'arcade'`),
    check("matches_ended_with_reason", sql`(${t.endedAt} is null) = (${t.endReason} is null)`),
  ],
).enableRLS();

/**
 * A player's place in a match. Moves and results belong to the seat, not to the account, so they
 * survive when the account is deleted.
 */
export const matchPlayers = pgTable(
  "match_players",
  {
    matchId: uuid()
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    /** 0 for the first player, 1 for the second. In a series, players keep their seats. */
    seat: smallint().notNull(),
    /** Null once the account is deleted. Show "Deleted player". */
    playerId: uuid().references(() => profiles.id, { onDelete: "set null" }),
    /** Null while the match is running. In a draw nobody has "win". */
    result: matchResult(),
    /** Null in unrated matches, like `ratingAfter`. */
    ratingBefore: doublePrecision(),
    ratingAfter: doublePrecision(),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.seat] }),
    unique("match_players_player_once").on(t.matchId, t.playerId),
    uniqueIndex("match_players_one_winner").on(t.matchId).where(sql`${t.result} = 'win'`),
    index("match_players_player").on(t.playerId),
    check("match_players_seat_not_negative", sql`${t.seat} >= 0`),
    check(
      "match_players_rating_pair",
      sql`(${t.ratingBefore} is null) = (${t.ratingAfter} is null)`,
    ),
  ],
).enableRLS();

/** Every accepted move and undo. */
export const matchMoves = pgTable(
  "match_moves",
  {
    matchId: uuid().notNull(),
    seat: smallint().notNull(),
    /** The state's `moveCount` before this move, so the first move is 0. */
    seq: integer().notNull(),
    move: jsonb().$type<Move | { readonly type: "undo" }>().notNull(),
    /** Server time. No default: moves may be written in batches after they were played. */
    playedAt: time().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.seat, t.seq] }),
    foreignKey({
      name: "match_moves_match_player_fk",
      columns: [t.matchId, t.seat],
      foreignColumns: [matchPlayers.matchId, matchPlayers.seat],
    }).onDelete("cascade"),
    check("match_moves_seq_not_negative", sql`${t.seq} >= 0`),
    check("match_moves_move_is_object", sql`jsonb_typeof(${t.move}) = 'object'`),
  ],
).enableRLS();

/**
 * Balances. Created with the profile and changed by inserting into `ledger`; a trigger rejects
 * direct writes.
 */
export const wallets = pgTable(
  "wallets",
  {
    playerId: uuid()
      .primaryKey()
      .references(() => profiles.id, { onDelete: "cascade" }),
    coins: amount().notNull().default(0),
    gems: amount().notNull().default(0),
    xp: amount().notNull().default(0),
  },
  (t) => [
    check("wallets_coins_not_negative", sql`${t.coins} >= 0`),
    check("wallets_gems_not_negative", sql`${t.gems} >= 0`),
    check("wallets_xp_not_negative", sql`${t.xp} >= 0`),
  ],
).enableRLS();

/**
 * One row per `EconomyEvent`. Inserting a row also applies it to `wallets` and `inventory`, and
 * fails if a balance would go below zero or is not the one the row states. Rows can never be changed
 * or deleted; only deleting the account clears `playerId`.
 */
export const ledger = pgTable(
  "ledger",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Required on insert. Null once the account is deleted. */
    playerId: uuid().references(() => profiles.id, { onDelete: "set null" }),
    /**
     * Names the thing that happened to the player, so it can only be booked once for them. Must not
     * contain the player id, because the key outlives the account.
     */
    idempotencyKey: text().notNull(),
    type: ledgerType().notNull(),
    /** Set exactly when `type` is "rewardGranted". */
    reason: rewardReason(),
    /** Which reward from the economy config. Null if the row is not one of those. */
    rewardId: text(),
    /** Changes, not balances. Negative when the player pays. */
    coins: amount().notNull().default(0),
    gems: amount().notNull().default(0),
    xp: amount().notNull().default(0),
    items: jsonb().$type<readonly ItemChange[]>().notNull().default([]),
    /**
     * The balances after this row, and below the new count of every item in `items`. Required on
     * insert: whoever writes the row says what the result is, and a trigger refuses the row if the
     * wallet or inventory says otherwise. Null only in rows from before these columns existed.
     */
    coinsAfter: amount(),
    gemsAfter: amount(),
    xpAfter: amount(),
    itemsAfter: jsonb().$type<readonly { readonly itemId: string; readonly count: number }[]>(),
    matchId: uuid().references(() => matches.id),
    /** The Arcade coin table of an entry fee or payout. */
    tableId: text(),
    /** Chosen by the player's app, so it is unique for that player only. */
    purchaseId: text(),
    productId: text(),
    createdAt: time().notNull().defaultNow(),
    /** The order in which a player's rows were booked. `createdAt` can be equal. */
    seq: amount().generatedAlwaysAsIdentity(),
  },
  (t) => [
    // Null player ids are never equal, so the rows of deleted accounts do not collide.
    unique("ledger_idempotency_key_unique").on(t.playerId, t.idempotencyKey),
    unique("ledger_purchase_id_unique").on(t.playerId, t.purchaseId),
    index("ledger_player").on(t.playerId, t.createdAt),
    uniqueIndex("ledger_friend_invite_once")
      .on(t.playerId)
      .where(sql`${t.reason} = 'friendInvite'`),
    check(
      "ledger_key_without_player_id",
      sql`position(${t.playerId}::text in ${t.idempotencyKey}) = 0`,
    ),
    check(
      "ledger_reason_for_rewards",
      sql`(${t.type} = 'rewardGranted') = (${t.reason} is not null)`,
    ),
    check(
      "ledger_reward_id_for_rewards",
      sql`${t.rewardId} is null or ${t.type} = 'rewardGranted'`,
    ),
    check(
      "ledger_purchase_fields",
      sql`(${t.type} = 'purchase') = (${t.purchaseId} is not null) and (${t.type} = 'purchase') = (${t.productId} is not null)`,
    ),
    check(
      "ledger_table_fields",
      sql`(${t.type} in ('entryFee', 'payout')) = (${t.tableId} is not null) and (${t.tableId} is null or ${t.matchId} is not null)`,
    ),
    check("ledger_purchase_without_match", sql`${t.type} <> 'purchase' or ${t.matchId} is null`),
    check("ledger_items_is_array", sql`jsonb_typeof(${t.items}) = 'array'`),
    check(
      "ledger_changes_something",
      sql`${t.coins} <> 0 or ${t.gems} <> 0 or ${t.xp} <> 0 or ${t.items} <> '[]'`,
    ),
    check(
      "ledger_rewards_only_add",
      sql`${t.type} <> 'rewardGranted' or (${t.coins} >= 0 and ${t.gems} >= 0 and ${t.xp} >= 0)`,
    ),
    check(
      "ledger_entry_fee_and_payout_are_coins",
      sql`${t.type} not in ('entryFee', 'payout') or (${t.gems} = 0 and ${t.xp} = 0 and ${t.items} = '[]' and (${t.coins} < 0) = (${t.type} = 'entryFee'))`,
    ),
  ],
).enableRLS();

/** Power-ups and cosmetics. Like `wallets`, it changes only through `ledger`. */
export const inventory = pgTable(
  "inventory",
  {
    playerId: uuid()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    /** From the item list in the game config. */
    itemId: text().notNull(),
    quantity: amount().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.itemId] }),
    check("inventory_item_id_not_empty", sql`${t.itemId} <> ''`),
    check("inventory_quantity_not_negative", sql`${t.quantity} >= 0`),
  ],
).enableRLS();

/**
 * The cosmetics in use. The server checks that the item fits the slot.
 *
 * No row means the default from `DEFAULT_COSMETICS`. Defaults are never in `inventory`, so they
 * cannot be stored here: to equip one, delete the slot's row.
 */
export const equippedCosmetics = pgTable(
  "equipped_cosmetics",
  {
    playerId: uuid().notNull(),
    slot: cosmeticSlot().notNull(),
    itemId: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.slot] }),
    foreignKey({
      name: "equipped_cosmetics_inventory_fk",
      columns: [t.playerId, t.itemId],
      foreignColumns: [inventory.playerId, inventory.itemId],
    }).onDelete("cascade"),
  ],
).enableRLS();

/** A link to invite one friend. */
export const invites = pgTable(
  "invites",
  {
    /** The secret part of the link. Must be random and long enough not to be guessed. */
    code: text().primaryKey(),
    inviterId: uuid()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: time().notNull().defaultNow(),
    acceptedAt: time(),
    /** Null until accepted, and again once that account is deleted. */
    acceptedBy: uuid().references(() => profiles.id, { onDelete: "set null" }),
    /** The match played through this invite. */
    matchId: uuid().references(() => matches.id, { onDelete: "set null" }),
  },
  (t) => [
    index("invites_inviter").on(t.inviterId),
    index("invites_accepted_by").on(t.acceptedBy),
    check("invites_code_not_empty", sql`${t.code} <> ''`),
    check("invites_not_self", sql`${t.acceptedBy} <> ${t.inviterId}`),
    check("invites_accepted_at", sql`${t.acceptedBy} is null or ${t.acceptedAt} is not null`),
  ],
).enableRLS();

/** One row per friendship. The smaller id comes first, so a pair cannot be stored twice. */
export const friends = pgTable(
  "friends",
  {
    playerA: uuid()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    playerB: uuid()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.playerA, t.playerB] }),
    index("friends_player_b").on(t.playerB),
    check("friends_ordered", sql`${t.playerA} < ${t.playerB}`),
  ],
).enableRLS();

/** Ranked seasons. They cannot overlap (see migrations/0001_guards.sql). */
export const seasons = pgTable(
  "seasons",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** For example "Diamond Season 3". */
    name: text().notNull().unique(),
    startsAt: time().notNull(),
    endsAt: time().notNull(),
  },
  (t) => [check("seasons_end_after_start", sql`${t.endsAt} > ${t.startsAt}`)],
).enableRLS();
