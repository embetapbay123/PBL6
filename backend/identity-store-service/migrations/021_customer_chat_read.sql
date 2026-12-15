-- D-67: customers see unread Store replies. Existing messages start as read.
ALTER TABLE store_conversation ADD COLUMN customer_read_sequence bigint NOT NULL DEFAULT 0;
UPDATE store_conversation SET customer_read_sequence=store_message_sequence;
CREATE INDEX store_message_unread_store ON store_message(conversation_id,store_sequence) WHERE sender_side='STORE';
