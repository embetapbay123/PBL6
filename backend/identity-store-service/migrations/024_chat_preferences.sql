-- Each side pins and mutes on its own; Store staff share one inbox.
ALTER TABLE store_conversation ADD COLUMN customer_pinned boolean NOT NULL DEFAULT false;
ALTER TABLE store_conversation ADD COLUMN customer_muted boolean NOT NULL DEFAULT false;
ALTER TABLE store_conversation ADD COLUMN store_pinned boolean NOT NULL DEFAULT false;
ALTER TABLE store_conversation ADD COLUMN store_muted boolean NOT NULL DEFAULT false;

-- One ordered list of saved replies per Store, replaced as a whole.
CREATE TABLE store_quick_reply (
  store_id uuid PRIMARY KEY REFERENCES store(id) ON DELETE CASCADE,
  items text[] NOT NULL DEFAULT '{}' CHECK (cardinality(items) <= 20),
  version integer NOT NULL DEFAULT 1,
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
