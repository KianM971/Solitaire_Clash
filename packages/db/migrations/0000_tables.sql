CREATE TYPE "public"."cosmetic_slot" AS ENUM('cardBack', 'table');--> statement-breakpoint
CREATE TYPE "public"."ledger_type" AS ENUM('rewardGranted', 'purchase', 'entryFee', 'payout');--> statement-breakpoint
CREATE TYPE "public"."match_end_reason" AS ENUM('cleared', 'timeout', 'forfeit');--> statement-breakpoint
CREATE TYPE "public"."match_mode" AS ENUM('ranked', 'bestOf3', 'casual', 'arcade', 'friend');--> statement-breakpoint
CREATE TYPE "public"."match_result" AS ENUM('win', 'loss', 'draw');--> statement-breakpoint
CREATE TYPE "public"."rated_mode" AS ENUM('ranked', 'bestOf3');--> statement-breakpoint
CREATE TYPE "public"."reward_reason" AS ENUM('matchPlayed', 'quest', 'streak', 'levelUp', 'rankUp', 'season', 'battlePass', 'chest', 'friendInvite');--> statement-breakpoint
CREATE TABLE "deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seed" text NOT NULL,
	"draw_count" smallint NOT NULL,
	"difficulty" double precision NOT NULL,
	"solution_length" integer NOT NULL,
	"use_count" integer DEFAULT 0 NOT NULL,
	"retired" boolean DEFAULT false NOT NULL,
	CONSTRAINT "deals_seed_draw_count_unique" UNIQUE("seed","draw_count"),
	CONSTRAINT "deals_seed_format" CHECK ("deals"."seed" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "deals_draw_count_valid" CHECK ("deals"."draw_count" in (1, 3)),
	CONSTRAINT "deals_difficulty_finite" CHECK ("deals"."difficulty" > '-Infinity' and "deals"."difficulty" < 'Infinity'),
	CONSTRAINT "deals_solution_length_positive" CHECK ("deals"."solution_length" > 0),
	CONSTRAINT "deals_use_count_not_negative" CHECK ("deals"."use_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "deals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "equipped_cosmetics" (
	"player_id" uuid NOT NULL,
	"slot" "cosmetic_slot" NOT NULL,
	"item_id" text NOT NULL,
	CONSTRAINT "equipped_cosmetics_player_id_slot_pk" PRIMARY KEY("player_id","slot")
);
--> statement-breakpoint
ALTER TABLE "equipped_cosmetics" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "friends" (
	"player_a" uuid NOT NULL,
	"player_b" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "friends_player_a_player_b_pk" PRIMARY KEY("player_a","player_b"),
	CONSTRAINT "friends_ordered" CHECK ("friends"."player_a" < "friends"."player_b")
);
--> statement-breakpoint
ALTER TABLE "friends" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inventory" (
	"player_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "inventory_player_id_item_id_pk" PRIMARY KEY("player_id","item_id"),
	CONSTRAINT "inventory_item_id_not_empty" CHECK ("inventory"."item_id" <> ''),
	CONSTRAINT "inventory_quantity_not_negative" CHECK ("inventory"."quantity" >= 0)
);
--> statement-breakpoint
ALTER TABLE "inventory" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invites" (
	"code" text PRIMARY KEY NOT NULL,
	"inviter_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp (3) with time zone,
	"accepted_by" uuid,
	"match_id" uuid,
	CONSTRAINT "invites_code_not_empty" CHECK ("invites"."code" <> ''),
	CONSTRAINT "invites_not_self" CHECK ("invites"."accepted_by" <> "invites"."inviter_id"),
	CONSTRAINT "invites_accepted_at" CHECK ("invites"."accepted_by" is null or "invites"."accepted_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid,
	"idempotency_key" text NOT NULL,
	"type" "ledger_type" NOT NULL,
	"reason" "reward_reason",
	"coins" bigint DEFAULT 0 NOT NULL,
	"gems" bigint DEFAULT 0 NOT NULL,
	"xp" bigint DEFAULT 0 NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"match_id" uuid,
	"table_id" text,
	"purchase_id" text,
	"product_id" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "ledger_purchase_id_unique" UNIQUE("purchase_id"),
	CONSTRAINT "ledger_key_without_player_id" CHECK (position("ledger"."player_id"::text in "ledger"."idempotency_key") = 0),
	CONSTRAINT "ledger_reason_for_rewards" CHECK (("ledger"."type" = 'rewardGranted') = ("ledger"."reason" is not null)),
	CONSTRAINT "ledger_purchase_fields" CHECK (("ledger"."type" = 'purchase') = ("ledger"."purchase_id" is not null) and ("ledger"."type" = 'purchase') = ("ledger"."product_id" is not null)),
	CONSTRAINT "ledger_table_fields" CHECK (("ledger"."type" in ('entryFee', 'payout')) = ("ledger"."table_id" is not null) and ("ledger"."table_id" is null or "ledger"."match_id" is not null)),
	CONSTRAINT "ledger_purchase_without_match" CHECK ("ledger"."type" <> 'purchase' or "ledger"."match_id" is null),
	CONSTRAINT "ledger_items_is_array" CHECK (jsonb_typeof("ledger"."items") = 'array'),
	CONSTRAINT "ledger_changes_something" CHECK ("ledger"."coins" <> 0 or "ledger"."gems" <> 0 or "ledger"."xp" <> 0 or "ledger"."items" <> '[]'),
	CONSTRAINT "ledger_rewards_only_add" CHECK ("ledger"."type" <> 'rewardGranted' or ("ledger"."coins" >= 0 and "ledger"."gems" >= 0 and "ledger"."xp" >= 0)),
	CONSTRAINT "ledger_entry_fee_and_payout_are_coins" CHECK ("ledger"."type" not in ('entryFee', 'payout') or ("ledger"."gems" = 0 and "ledger"."xp" = 0 and "ledger"."items" = '[]' and ("ledger"."coins" < 0) = ("ledger"."type" = 'entryFee')))
);
--> statement-breakpoint
ALTER TABLE "ledger" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "match_moves" (
	"match_id" uuid NOT NULL,
	"seat" smallint NOT NULL,
	"seq" integer NOT NULL,
	"move" jsonb NOT NULL,
	"played_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "match_moves_match_id_seat_seq_pk" PRIMARY KEY("match_id","seat","seq"),
	CONSTRAINT "match_moves_seq_not_negative" CHECK ("match_moves"."seq" >= 0),
	CONSTRAINT "match_moves_move_is_object" CHECK (jsonb_typeof("match_moves"."move") = 'object')
);
--> statement-breakpoint
ALTER TABLE "match_moves" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "match_players" (
	"match_id" uuid NOT NULL,
	"seat" smallint NOT NULL,
	"player_id" uuid,
	"result" "match_result",
	"rating_before" double precision,
	"rating_after" double precision,
	CONSTRAINT "match_players_match_id_seat_pk" PRIMARY KEY("match_id","seat"),
	CONSTRAINT "match_players_player_once" UNIQUE("match_id","player_id"),
	CONSTRAINT "match_players_seat_not_negative" CHECK ("match_players"."seat" >= 0),
	CONSTRAINT "match_players_rating_pair" CHECK (("match_players"."rating_before" is null) = ("match_players"."rating_after" is null))
);
--> statement-breakpoint
ALTER TABLE "match_players" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mode" "match_mode" NOT NULL,
	"deal_id" uuid NOT NULL,
	"swap_red_suits" boolean NOT NULL,
	"swap_black_suits" boolean NOT NULL,
	"swap_colors" boolean NOT NULL,
	"table_id" text,
	"starts_at" timestamp (3) with time zone NOT NULL,
	"deadline" timestamp (3) with time zone,
	"ended_at" timestamp (3) with time zone,
	"end_reason" "match_end_reason",
	CONSTRAINT "matches_table_only_in_arcade" CHECK ("matches"."table_id" is null or "matches"."mode" = 'arcade'),
	CONSTRAINT "matches_ended_with_reason" CHECK (("matches"."ended_at" is null) = ("matches"."end_reason" is null))
);
--> statement-breakpoint
ALTER TABLE "matches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_display_name_not_blank" CHECK (btrim("profiles"."display_name") <> '')
);
--> statement-breakpoint
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ratings" (
	"player_id" uuid NOT NULL,
	"mode" "rated_mode" NOT NULL,
	"rating" double precision NOT NULL,
	"deviation" double precision NOT NULL,
	"volatility" double precision NOT NULL,
	"games_played" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ratings_player_id_mode_pk" PRIMARY KEY("player_id","mode"),
	CONSTRAINT "ratings_rating_finite" CHECK ("ratings"."rating" > '-Infinity' and "ratings"."rating" < 'Infinity'),
	CONSTRAINT "ratings_deviation_positive" CHECK ("ratings"."deviation" > 0 and "ratings"."deviation" > '-Infinity' and "ratings"."deviation" < 'Infinity'),
	CONSTRAINT "ratings_volatility_positive" CHECK ("ratings"."volatility" > 0 and "ratings"."volatility" > '-Infinity' and "ratings"."volatility" < 'Infinity'),
	CONSTRAINT "ratings_games_played_not_negative" CHECK ("ratings"."games_played" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ratings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "seasons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"starts_at" timestamp (3) with time zone NOT NULL,
	"ends_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "seasons_name_unique" UNIQUE("name"),
	CONSTRAINT "seasons_end_after_start" CHECK ("seasons"."ends_at" > "seasons"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "seasons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "wallets" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"coins" bigint DEFAULT 0 NOT NULL,
	"gems" bigint DEFAULT 0 NOT NULL,
	"xp" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "wallets_coins_not_negative" CHECK ("wallets"."coins" >= 0),
	CONSTRAINT "wallets_gems_not_negative" CHECK ("wallets"."gems" >= 0),
	CONSTRAINT "wallets_xp_not_negative" CHECK ("wallets"."xp" >= 0)
);
--> statement-breakpoint
ALTER TABLE "wallets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "equipped_cosmetics" ADD CONSTRAINT "equipped_cosmetics_inventory_fk" FOREIGN KEY ("player_id","item_id") REFERENCES "public"."inventory"("player_id","item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friends" ADD CONSTRAINT "friends_player_a_profiles_id_fk" FOREIGN KEY ("player_a") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friends" ADD CONSTRAINT "friends_player_b_profiles_id_fk" FOREIGN KEY ("player_b") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_player_id_profiles_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_inviter_id_profiles_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_accepted_by_profiles_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_player_id_profiles_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_moves" ADD CONSTRAINT "match_moves_match_player_fk" FOREIGN KEY ("match_id","seat") REFERENCES "public"."match_players"("match_id","seat") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_player_id_profiles_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_player_id_profiles_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_player_id_profiles_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deals_available" ON "deals" USING btree ("draw_count","difficulty") WHERE not "deals"."retired";--> statement-breakpoint
CREATE INDEX "friends_player_b" ON "friends" USING btree ("player_b");--> statement-breakpoint
CREATE INDEX "invites_inviter" ON "invites" USING btree ("inviter_id");--> statement-breakpoint
CREATE INDEX "invites_accepted_by" ON "invites" USING btree ("accepted_by");--> statement-breakpoint
CREATE INDEX "ledger_player" ON "ledger" USING btree ("player_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_friend_invite_once" ON "ledger" USING btree ("player_id") WHERE "ledger"."reason" = 'friendInvite';--> statement-breakpoint
CREATE UNIQUE INDEX "match_players_one_winner" ON "match_players" USING btree ("match_id") WHERE "match_players"."result" = 'win';--> statement-breakpoint
CREATE INDEX "match_players_player" ON "match_players" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "ratings_leaderboard" ON "ratings" USING btree ("mode","rating" DESC NULLS LAST);