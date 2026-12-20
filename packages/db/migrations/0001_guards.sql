-- Guarantees that Drizzle's schema cannot express. The README explains the rules.

CREATE FUNCTION "reject_write"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION '% on "%" is not allowed', TG_OP, TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;--> statement-breakpoint

-- Ledger rows are permanent. The one exception is clearing player_id when the account is deleted,
-- which the foreign key does after the profile is gone.
CREATE FUNCTION "protect_ledger_row"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.player_id IS NULL
    AND to_jsonb(NEW) - 'player_id' = to_jsonb(OLD) - 'player_id'
    AND NOT EXISTS (SELECT FROM public.profiles WHERE id = OLD.player_id)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'UPDATE on "ledger" is not allowed' USING ERRCODE = 'restrict_violation';
END $$;--> statement-breakpoint
CREATE TRIGGER "ledger_no_update" BEFORE UPDATE ON "ledger"
  FOR EACH ROW EXECUTE FUNCTION "protect_ledger_row"();--> statement-breakpoint
CREATE TRIGGER "ledger_no_delete" BEFORE DELETE OR TRUNCATE ON "ledger"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_write"();--> statement-breakpoint

-- Every profile has a wallet from the start.
CREATE FUNCTION "create_wallet"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  INSERT INTO public.wallets (player_id) VALUES (NEW.id);
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER "profiles_create_wallet" AFTER INSERT ON "profiles"
  FOR EACH ROW EXECUTE FUNCTION "create_wallet"();--> statement-breakpoint

-- Applies a new ledger row to the wallet and inventory. Their checks stop it below zero.
-- This must run AFTER the insert: a BEFORE trigger would also run for a row that is then skipped
-- by ON CONFLICT DO NOTHING, and pay it out twice.
CREATE FUNCTION "apply_ledger_row"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  item jsonb;
BEGIN
  IF NEW.player_id IS NULL THEN
    RAISE EXCEPTION 'A new ledger row needs a player_id' USING ERRCODE = 'not_null_violation';
  END IF;
  UPDATE public.wallets
    SET coins = coins + NEW.coins, gems = gems + NEW.gems, xp = xp + NEW.xp
    WHERE player_id = NEW.player_id;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
    INSERT INTO public.inventory (player_id, item_id, quantity)
      VALUES (NEW.player_id, item ->> 'itemId', 0)
      ON CONFLICT DO NOTHING;
    UPDATE public.inventory
      SET quantity = quantity + (item ->> 'quantity')::integer
      WHERE player_id = NEW.player_id AND item_id = item ->> 'itemId';
  END LOOP;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER "ledger_apply" AFTER INSERT ON "ledger"
  FOR EACH ROW EXECUTE FUNCTION "apply_ledger_row"();--> statement-breakpoint

-- Balances change only through the triggers above, or by deleting the account. Those writes run
-- inside another trigger, so their depth is above 0.
CREATE TRIGGER "wallets_only_through_ledger"
  BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "wallets"
  FOR EACH STATEMENT WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION "reject_write"();--> statement-breakpoint
CREATE TRIGGER "inventory_only_through_ledger"
  BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "inventory"
  FOR EACH STATEMENT WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION "reject_write"();--> statement-breakpoint

-- One season at a time. A season may start the moment the previous one ends.
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_no_overlap"
  EXCLUDE USING gist (tstzrange("starts_at", "ends_at") WITH &&);
