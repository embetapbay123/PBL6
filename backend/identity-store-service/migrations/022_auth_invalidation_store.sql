-- The cached auth context carries store_membership.store_status, but 019 watched no table that changes it.
-- A locked or reopened Store now drops the cached context of every member, like any other context change.
CREATE FUNCTION auth_invalidate_store() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth_invalidation(user_id)
    SELECT DISTINCT user_id FROM store_membership WHERE store_id = NEW.id AND status = 'ACTIVE';
  RETURN NULL;
END $$;

CREATE TRIGGER auth_invalidate_store_status AFTER UPDATE OF status ON store
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION auth_invalidate_store();
