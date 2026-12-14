-- Retention deletes old inbox dedup keys by age.
CREATE INDEX IF NOT EXISTS inbox_received_at ON inbox(received_at);
