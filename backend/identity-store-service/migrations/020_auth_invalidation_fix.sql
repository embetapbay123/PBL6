-- 019's trigger read OLD.user_id in one boolean expression for every table; PL/pgSQL evaluates
-- all operands, so UPDATE on "user" failed. Branch per table instead.
CREATE OR REPLACE FUNCTION auth_invalidate_user() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; previous uuid;
BEGIN
  IF TG_TABLE_NAME = 'membership_permission' THEN
    IF TG_OP = 'DELETE' THEN
      SELECT user_id INTO target FROM store_membership WHERE id = OLD.membership_id;
    ELSE
      SELECT user_id INTO target FROM store_membership WHERE id = NEW.membership_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'user' THEN
    IF TG_OP = 'DELETE' THEN target := OLD.id; ELSE target := NEW.id; END IF;
  ELSE
    IF TG_OP = 'DELETE' THEN target := OLD.user_id; ELSE target := NEW.user_id; END IF;
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('user_role', 'store_membership') THEN
      previous := OLD.user_id;
    END IF;
  END IF;
  IF target IS NOT NULL THEN INSERT INTO auth_invalidation(user_id) VALUES(target); END IF;
  IF previous IS NOT NULL AND previous IS DISTINCT FROM target THEN
    INSERT INTO auth_invalidation(user_id) VALUES(previous);
  END IF;
  RETURN NULL;
END $$;
