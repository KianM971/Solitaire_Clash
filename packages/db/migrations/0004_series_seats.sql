-- A series stores its winner as a seat. If two players swapped seats between games, that seat would
-- name the wrong winner once the accounts are deleted, so players keep their seats.
CREATE FUNCTION "keep_series_seat"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (
    SELECT FROM public.matches this
      JOIN public.matches other ON other.series_id = this.series_id AND other.id <> this.id
      JOIN public.match_players p ON p.match_id = other.id
      WHERE this.id = NEW.match_id
        AND (p.seat = NEW.seat) <> (p.player_id = NEW.player_id)
  ) THEN
    RAISE EXCEPTION 'Players must keep their seats in a series'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'match_players_series_seat';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
-- Clearing player_id when an account is deleted moves nobody, so it is not checked.
CREATE TRIGGER "match_players_series_seat" BEFORE INSERT OR UPDATE OF "seat", "player_id" ON "match_players"
  FOR EACH ROW WHEN (NEW.player_id IS NOT NULL) EXECUTE FUNCTION "keep_series_seat"();
