-- Old SePay top-ups kept the event and signed payload hash, but not the QR reference.
-- The original payload is needed to identify the wallet before crediting it.
CREATE VIEW pending_wallet_topup_reconciliation AS
SELECT r.event_id, r.amount_vnd, r.received_at
FROM payment_callback_receipt r
WHERE r.provider = 'SEPAY_TEST' AND r.disposition = 'ALREADY_SUCCEEDED'
  AND r.attempt_id IS NULL AND r.amount_vnd > 0
  AND NOT EXISTS (
    SELECT 1 FROM wallet_topup_receipt t
    WHERE t.provider = r.provider AND t.event_id = r.event_id
  );
