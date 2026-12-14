-- D-85: a return may cover only some lines (NULL keeps the whole order), with photo evidence.
ALTER TABLE order_return_request ADD COLUMN IF NOT EXISTS requested_lines jsonb;
CREATE TABLE IF NOT EXISTS order_return_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES order_return_request(id),
  content_type varchar(20) NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp')),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 1048576),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_return_evidence_request_idx ON order_return_evidence(request_id, created_at);
