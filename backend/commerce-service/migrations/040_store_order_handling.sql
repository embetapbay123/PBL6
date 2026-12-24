-- The Shop's own note on an order. Customers never see it.
CREATE TABLE store_order_note (
  order_id uuid PRIMARY KEY REFERENCES "order"(id) ON DELETE CASCADE,
  note varchar(500) NOT NULL,
  version integer NOT NULL DEFAULT 1,
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The day the Shop chose for the carrier to come. Older parcels have none.
ALTER TABLE shipping_shipment ADD COLUMN pickup_date date;

-- Pickup hours and holiday mode. A Shop without a row is open with the default hours.
CREATE TABLE store_shipping_setting (
  store_id uuid PRIMARY KEY,
  paused boolean NOT NULL DEFAULT false,
  pause_note varchar(200),
  resume_on date,
  pickup_from varchar(5) NOT NULL DEFAULT '08:00',
  pickup_to varchar(5) NOT NULL DEFAULT '18:00',
  version integer NOT NULL DEFAULT 1,
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (pickup_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND pickup_to ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND pickup_from < pickup_to)
);
