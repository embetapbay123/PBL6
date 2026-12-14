-- BR-49: after the Store confirms, a customer asks to cancel; the Store answers or the system accepts on timeout.
CREATE TABLE IF NOT EXISTS order_cancel_request (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES "order"(id),
  customer_user_id uuid NOT NULL,
  reason varchar(200) NOT NULL,
  status varchar(20) NOT NULL CHECK(status IN ('REQUESTED','ACCEPTED','REJECTED')),
  respond_by timestamptz NOT NULL,
  decision_note varchar(200),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS order_cancel_request_open ON order_cancel_request(order_id) WHERE status='REQUESTED';
CREATE INDEX IF NOT EXISTS order_cancel_request_due ON order_cancel_request(respond_by) WHERE status='REQUESTED';
