-- A player can change the name once. After that both columns are final.
CREATE TRIGGER "profiles_name_changed_once" BEFORE UPDATE ON "profiles"
  FOR EACH ROW WHEN (
    OLD.name_changed_at IS NOT NULL AND (
      NEW.name_changed_at IS DISTINCT FROM OLD.name_changed_at
      OR NEW.display_name IS DISTINCT FROM OLD.display_name
    )
  ) EXECUTE FUNCTION "reject_write"();
