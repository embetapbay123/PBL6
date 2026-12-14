-- Relay claims rows with a short lease instead of holding row locks while publishing.
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS locked_until timestamptz;
-- Retention jobs delete published outbox rows and old inbox dedup keys by age.
CREATE INDEX IF NOT EXISTS outbox_published_at ON outbox(published_at) WHERE published_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS inbox_received_at ON inbox(received_at);
