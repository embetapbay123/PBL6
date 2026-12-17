-- Preserve names at write time. Old movements without evidence remain unsnapshotted.
ALTER TABLE stock_movement ADD COLUMN sku_snapshot text;

CREATE TABLE variant_sku_history (
  store_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  sku text NOT NULL,
  PRIMARY KEY (store_id, variant_id, sku)
);

CREATE FUNCTION remember_variant_sku() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO variant_sku_history(store_id, variant_id, sku)
  VALUES (OLD.store_id, OLD.id, OLD.sku) ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER remember_variant_sku AFTER UPDATE OF sku ON product_variant
FOR EACH ROW WHEN (OLD.sku IS DISTINCT FROM NEW.sku AND OLD.sku IS NOT NULL)
EXECUTE FUNCTION remember_variant_sku();

CREATE FUNCTION snapshot_movement_sku() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT v.sku INTO NEW.sku_snapshot FROM inventory i
  JOIN product_variant v ON v.id=i.variant_id AND v.store_id=i.store_id
  WHERE i.id=NEW.inventory_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER snapshot_movement_sku BEFORE INSERT ON stock_movement
FOR EACH ROW EXECUTE FUNCTION snapshot_movement_sku();
