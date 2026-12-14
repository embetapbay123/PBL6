-- Recompute from verified order-linked sale/return/exchange movements only.
UPDATE product p SET sold_count=GREATEST(0,COALESCE((
  SELECT SUM(-sm.delta_quantity)
  FROM stock_movement sm
  JOIN inventory i ON i.id=sm.inventory_id
  JOIN product_variant v ON v.id=i.variant_id
  WHERE v.product_id=p.id
    AND sm.order_id IS NOT NULL
    AND sm.reason IN ('CONSUME','RESTOCK','RETURN_RECEIVED','EXCHANGE_DISPATCH','EXCHANGE_RETURN')
),0))::integer;
