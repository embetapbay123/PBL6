-- D-288. Separate the platform's acknowledgement from the time of each carrier event.
-- The financial journal continues to use its original posting date.
ALTER TABLE shipping_shipment
  ADD COLUMN cod_collected_recorded_at timestamptz,
  ADD COLUMN cod_remitted_recorded_at timestamptz;

-- Previously the collection timestamp came from now() in the evidence transaction.
-- Retain it and restore the carrier time only where there is a distinct delivery event.
UPDATE shipping_shipment s SET
  cod_collected_recorded_at = s.cod_collected_at,
  cod_collected_at = CASE WHEN s.delivered_at IS NOT NULL AND
    (s.cod_remitted_at IS NULL OR s.delivered_at < s.cod_remitted_at)
    THEN s.delivered_at ELSE s.cod_collected_at END,
  cod_remitted_recorded_at = (
    SELECT min(e.created_at) FROM shipping_event e
    WHERE e.shipment_id=s.id AND e.status='DELIVERED' AND e.occurred_at=s.cod_remitted_at
  )
WHERE s.provider='PLATFORM' AND s.cod_collected_at IS NOT NULL;
