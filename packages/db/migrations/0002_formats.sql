CREATE TYPE "public"."match_format" AS ENUM('single', 'bestOf3', 'timeLimit');--> statement-breakpoint
CREATE TYPE "public"."series_end_reason" AS ENUM('wins', 'gamesPlayed', 'forfeit');--> statement-breakpoint
ALTER TYPE "public"."cosmetic_slot" ADD VALUE 'cardFace';--> statement-breakpoint
CREATE TABLE "series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ended_at" timestamp (3) with time zone,
	"end_reason" "series_end_reason",
	"winner_seat" smallint,
	CONSTRAINT "series_ended_with_reason" CHECK (("series"."ended_at" is null) = ("series"."end_reason" is null)),
	CONSTRAINT "series_winner_seat_valid" CHECK ("series"."winner_seat" in (0, 1)),
	CONSTRAINT "series_winner_with_reason" CHECK ("series"."winner_seat" is null or "series"."end_reason" is not null),
	CONSTRAINT "series_draw_only_after_all_games" CHECK ("series"."end_reason" = 'gamesPlayed' or "series"."end_reason" is null or "series"."winner_seat" is not null)
);
--> statement-breakpoint
ALTER TABLE "series" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "format" "match_format" DEFAULT 'single' NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "game_number" smallint;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_series_id_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."series"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_game_once_per_series" UNIQUE("series_id","game_number");--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_series_for_format" CHECK (("matches"."format" = 'bestOf3') = ("matches"."series_id" is not null));--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_series_with_game_number" CHECK (("matches"."series_id" is null) = ("matches"."game_number" is null));--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_game_number_valid" CHECK ("matches"."game_number" between 1 and 3);