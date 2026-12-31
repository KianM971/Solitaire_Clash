-- Replaces the function from 0001_guards.sql. New: the row must state the balances and item counts
-- it leads to, and is refused if they are wrong. Item counts can be as large as balances.
--
-- The UPDATE locks the wallet until the transaction ends, so a row that was calculated from
-- balances that somebody else has changed since cannot get through, at any isolation level.
CREATE OR REPLACE FUNCTION "apply_ledger_row"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  item jsonb;
  wallet public.wallets;
  counts jsonb;
BEGIN
  IF NEW.player_id IS NULL THEN
    RAISE EXCEPTION 'A new ledger row needs a player_id' USING ERRCODE = 'not_null_violation';
  END IF;
  UPDATE public.wallets
    SET coins = coins + NEW.coins, gems = gems + NEW.gems, xp = xp + NEW.xp
    WHERE player_id = NEW.player_id
    RETURNING * INTO wallet;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
    INSERT INTO public.inventory (player_id, item_id, quantity)
      VALUES (NEW.player_id, item ->> 'itemId', 0)
      ON CONFLICT DO NOTHING;
    UPDATE public.inventory
      SET quantity = quantity + (item ->> 'quantity')::bigint
      WHERE player_id = NEW.player_id AND item_id = item ->> 'itemId';
  END LOOP;

  IF (wallet.coins, wallet.gems, wallet.xp)
    IS DISTINCT FROM (NEW.coins_after, NEW.gems_after, NEW.xp_after)
  THEN
    RAISE EXCEPTION 'The balances after a ledger row must match the wallet'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ledger_balances_after';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('itemId', item_id, 'count', quantity)), '[]')
    INTO counts
    FROM public.inventory
    WHERE player_id = NEW.player_id
      AND item_id IN (SELECT value ->> 'itemId' FROM jsonb_array_elements(NEW.items));
  -- Both ways round, which compares the lists without their order. Also refuses null.
  IF (counts @> NEW.items_after AND NEW.items_after @> counts) IS NOT TRUE THEN
    RAISE EXCEPTION 'The item counts after a ledger row must match the inventory'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ledger_items_after';
  END IF;
  RETURN NULL;
END $$;
