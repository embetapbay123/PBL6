-- Other services cache the resolved auth context for a few seconds (shared/src/auth-cache.ts).
-- Every write that can change a user's context records an invalidation here, in the same
-- transaction as the change; the M3 worker turns these rows into Redis epoch bumps.
-- user_id NULL means "every user" (role or permission catalogue changed).
CREATE TABLE auth_invalidation(
  id bigserial PRIMARY KEY,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION auth_invalidate_user() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
  IF TG_TABLE_NAME = 'membership_permission' THEN
    SELECT user_id INTO target FROM store_membership
     WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.membership_id ELSE NEW.membership_id END;
  ELSIF TG_TABLE_NAME = 'user' THEN
    target := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  ELSE
    target := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  END IF;
  IF target IS NOT NULL THEN INSERT INTO auth_invalidation(user_id) VALUES(target); END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('user_role','store_membership') AND OLD.user_id IS DISTINCT FROM NEW.user_id THEN
    INSERT INTO auth_invalidation(user_id) VALUES(OLD.user_id);
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION auth_invalidate_all() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth_invalidation(user_id) VALUES(NULL);
  RETURN NULL;
END $$;

CREATE TRIGGER auth_invalidate_user_row AFTER UPDATE OR DELETE ON "user"
  FOR EACH ROW EXECUTE FUNCTION auth_invalidate_user();
CREATE TRIGGER auth_invalidate_user_role AFTER INSERT OR UPDATE OR DELETE ON user_role
  FOR EACH ROW EXECUTE FUNCTION auth_invalidate_user();
CREATE TRIGGER auth_invalidate_membership AFTER INSERT OR UPDATE OR DELETE ON store_membership
  FOR EACH ROW EXECUTE FUNCTION auth_invalidate_user();
CREATE TRIGGER auth_invalidate_membership_permission AFTER INSERT OR UPDATE OR DELETE ON membership_permission
  FOR EACH ROW EXECUTE FUNCTION auth_invalidate_user();
CREATE TRIGGER auth_invalidate_session AFTER UPDATE OF revoked_at OR DELETE ON refresh_session
  FOR EACH ROW EXECUTE FUNCTION auth_invalidate_user();
CREATE TRIGGER auth_invalidate_role AFTER INSERT OR UPDATE OR DELETE ON role
  FOR EACH STATEMENT EXECUTE FUNCTION auth_invalidate_all();
CREATE TRIGGER auth_invalidate_role_permission AFTER INSERT OR UPDATE OR DELETE ON role_permission
  FOR EACH STATEMENT EXECUTE FUNCTION auth_invalidate_all();
