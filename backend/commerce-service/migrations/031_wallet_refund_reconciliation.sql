ALTER TABLE refund_job ADD COLUMN IF NOT EXISTS wallet_funding_state text
  CHECK(wallet_funding_state IN ('PENDING','HELD','SETTLED'));

CREATE OR REPLACE FUNCTION payment_uses_wallet(payment_uuid uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM money_movement WHERE payment_id=payment_uuid AND kind='COLLECTION' AND source_type='CUSTOMER_WALLET')
    OR EXISTS(SELECT 1 FROM payment_attempt WHERE payment_id=payment_uuid AND provider='WALLET')
    OR EXISTS(SELECT 1 FROM wallet_transaction t JOIN payment p ON p.order_id=t.order_id
      WHERE p.id=payment_uuid AND t.type='PAYMENT' AND t.status='COMPLETED');
$$;

-- Freeze the old provider queue before new workers start. A registered execution
-- is an identity, not proof of dispatch; all evidence of attempts remains intact.
WITH assessment AS (
  SELECT j.refund_id,CASE WHEN j.status='PENDING' AND j.attempts=0
    AND j.lease_token IS NULL AND j.lease_until IS NULL AND j.provider_receipt IS NULL
    AND r.status='REQUESTED' AND j.execution_operation_id=j.operation_id
    AND NOT EXISTS(SELECT 1 FROM refund_execution e WHERE e.refund_id=r.id AND
      (e.operation_id<>j.execution_operation_id OR e.provider<>j.provider OR e.payment_reference<>j.payment_reference OR e.amount_vnd<>j.amount_vnd OR e.correlation_id<>j.correlation_id))
    AND NOT EXISTS(SELECT 1 FROM refund_recovery_request WHERE refund_id=r.id)
    AND NOT EXISTS(SELECT 1 FROM m2_audit WHERE target_type='Refund' AND target_id=r.id AND action<>'REQUEST')
    AND NOT EXISTS(SELECT 1 FROM money_movement WHERE payment_id=r.payment_id AND kind='REFUND')
    AND NOT EXISTS(SELECT 1 FROM payment_event WHERE payment_id=r.payment_id AND event_type='REFUNDED')
    THEN 'PENDING' ELSE 'HELD' END AS funding_state
  FROM refund_job j JOIN refund r ON r.id=j.refund_id
  WHERE j.wallet_funding_state IS NULL AND payment_uses_wallet(r.payment_id)
)
UPDATE refund_job j SET wallet_funding_state=a.funding_state,
  status=CASE WHEN j.status='DONE' THEN 'DONE' ELSE 'FAILED' END,
  lease_token=NULL,lease_until=NULL,
  last_error=CASE WHEN a.funding_state='PENDING' THEN 'WALLET_REFUND_PENDING' ELSE 'WALLET_SOURCE_RECONCILIATION_REQUIRED' END,
  updated_at=now()
FROM assessment a WHERE a.refund_id=j.refund_id;

UPDATE refund r SET status='UNKNOWN' FROM refund_job j
WHERE j.refund_id=r.id AND j.wallet_funding_state='HELD' AND r.status<>'SUCCEEDED';
UPDATE refund_recovery_request r SET status='BLOCKED',updated_at=now()
FROM refund_job j WHERE j.refund_id=r.refund_id AND j.wallet_funding_state='HELD' AND r.status='PENDING';

CREATE TABLE IF NOT EXISTS wallet_topup_receipt (
  provider text NOT NULL,event_id text NOT NULL,
  intent_id uuid NOT NULL REFERENCES wallet_topup_intent(id),user_id uuid NOT NULL,
  amount_vnd bigint NOT NULL CHECK(amount_vnd>0),
  transaction_id uuid NOT NULL UNIQUE REFERENCES wallet_transaction(id),
  created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(provider,event_id)
);
