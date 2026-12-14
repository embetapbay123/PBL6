ALTER TABLE payment_attempt DROP CONSTRAINT payment_attempt_provider_check;
ALTER TABLE payment_attempt ADD CONSTRAINT payment_attempt_provider_check
  CHECK(provider IN ('SEPAY_TEST','LEGACY_SANDBOX','INTEGRATION','WALLET'));

CREATE UNIQUE INDEX IF NOT EXISTS wallet_order_payment_once ON wallet_transaction(order_id)
  WHERE type='PAYMENT' AND status='COMPLETED';
CREATE UNIQUE INDEX IF NOT EXISTS wallet_order_refund_once ON wallet_transaction(order_id)
  WHERE type='REFUND' AND status='COMPLETED';

-- Recover the funding source only where the immutable journal and wallet debit agree.
-- Preserve any previously issued bank reference for transfer reconciliation.
UPDATE payment_attempt a SET status='UNKNOWN'
FROM payment p, wallet_transaction t, money_movement m
WHERE a.payment_id=p.id AND t.order_id=p.order_id AND t.type='PAYMENT'
  AND t.status='COMPLETED' AND a.status='SUCCEEDED' AND a.provider_reference<>t.reference_code
  AND m.payment_id=p.id AND m.kind='COLLECTION' AND m.source_type='CUSTOMER_WALLET'
  AND m.source_id=t.reference_code AND m.amount_vnd=t.amount_vnd AND p.collected_vnd=t.amount_vnd;

UPDATE payment_attempt a SET provider='WALLET'
FROM payment p, wallet_transaction t, money_movement m
WHERE a.payment_id=p.id AND t.order_id=p.order_id AND t.type='PAYMENT'
  AND t.status='COMPLETED' AND a.provider_reference=t.reference_code
  AND m.payment_id=p.id AND m.kind='COLLECTION' AND m.source_type='CUSTOMER_WALLET'
  AND m.source_id=t.reference_code AND m.amount_vnd=t.amount_vnd
  AND a.amount_vnd=t.amount_vnd;

INSERT INTO payment_attempt(id,payment_id,provider,provider_reference,amount_vnd,status)
SELECT gen_random_uuid(),p.id,'WALLET',t.reference_code,t.amount_vnd,'SUCCEEDED'
FROM payment p JOIN wallet_transaction t ON t.order_id=p.order_id
JOIN money_movement m ON m.payment_id=p.id AND m.kind='COLLECTION'
WHERE t.type='PAYMENT' AND t.status='COMPLETED' AND m.source_type='CUSTOMER_WALLET'
  AND m.source_id=t.reference_code AND m.amount_vnd=t.amount_vnd AND p.collected_vnd=t.amount_vnd
  AND NOT EXISTS(SELECT 1 FROM payment_attempt a WHERE a.provider_reference=t.reference_code);

WITH recovered AS (
  UPDATE "order" o SET status='RECOVERING',version=o.version+1
  FROM payment p,order_inventory_state s
  WHERE p.order_id=o.id AND s.order_id=o.id AND o.payment_method='SANDBOX'
    AND o.status='PREPARING' AND p.status='SUCCEEDED' AND p.collected_vnd=o.payable_vnd
    AND s.state='RESERVED'
    AND EXISTS(SELECT 1 FROM payment_attempt a WHERE a.payment_id=p.id AND a.provider='WALLET' AND a.status='SUCCEEDED')
  RETURNING o.id
)
INSERT INTO order_status_history(id,order_id,from_status,to_status,actor_user_id,reason,operation_id,created_at)
SELECT gen_random_uuid(),id,'PREPARING','RECOVERING','00000000-0000-0000-0000-000000000000',
  'WALLET_PAYMENT_RECOVERY',gen_random_uuid(),now() FROM recovered;

UPDATE order_inventory_state s SET next_attempt_at=now()
FROM "order" o WHERE o.id=s.order_id AND o.status='RECOVERING'
  AND EXISTS(SELECT 1 FROM payment_attempt a JOIN payment p ON p.id=a.payment_id
    WHERE p.order_id=o.id AND a.provider='WALLET' AND a.status='SUCCEEDED');
