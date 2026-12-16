-- D-279/D-281: a cancel accepted after the parcel is booked waits for the carrier to confirm the
-- cancellation. Refund, restock and voucher return happen only once every booked parcel is CANCELLED.
CREATE TABLE IF NOT EXISTS order_pending_cancellation (
  order_id uuid PRIMARY KEY REFERENCES "order"(id),
  reason varchar(200) NOT NULL,
  actor_user_id uuid NOT NULL,
  actor_kind varchar(20) CHECK(actor_kind IS NULL OR actor_kind IN ('CUSTOMER','STORE')),
  cancel_request_id uuid REFERENCES order_cancel_request(id),
  correlation_id varchar(100) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE order_cancel_request DROP CONSTRAINT IF EXISTS order_cancel_request_status_check;
ALTER TABLE order_cancel_request ADD CONSTRAINT order_cancel_request_status_check
  CHECK(status IN ('REQUESTED','CANCELLING','ACCEPTED','REJECTED'));
DROP INDEX IF EXISTS order_cancel_request_open;
CREATE UNIQUE INDEX IF NOT EXISTS order_cancel_request_open ON order_cancel_request(order_id) WHERE status IN ('REQUESTED','CANCELLING');
