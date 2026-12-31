ALTER TABLE "ledger" DROP CONSTRAINT "ledger_idempotency_key_unique";--> statement-breakpoint
ALTER TABLE "ledger" DROP CONSTRAINT "ledger_purchase_id_unique";--> statement-breakpoint
ALTER TABLE "inventory" ALTER COLUMN "quantity" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "reward_id" text;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "coins_after" bigint;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "gems_after" bigint;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "xp_after" bigint;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "items_after" jsonb;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "seq" bigint NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "ledger_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_idempotency_key_unique" UNIQUE("player_id","idempotency_key");--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_purchase_id_unique" UNIQUE("player_id","purchase_id");--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_reward_id_for_rewards" CHECK ("ledger"."reward_id" is null or "ledger"."type" = 'rewardGranted');