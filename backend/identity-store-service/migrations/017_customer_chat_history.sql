ALTER TABLE store_conversation
  ADD COLUMN customer_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN customer_deleted_through bigint NOT NULL DEFAULT 0;
