-- BR-30: a voucher use comes back when every order that used it closed before delivery.
-- The reversed rows move here so usage counts stay a plain count of voucher_redemption.
CREATE TABLE IF NOT EXISTS voucher_redemption_reversal (
  id uuid PRIMARY KEY,
  voucher_id uuid NOT NULL,
  purchase_group_id uuid NOT NULL,
  order_id uuid NOT NULL,
  customer_user_id uuid NOT NULL,
  discount_vnd bigint NOT NULL,
  redeemed_at timestamptz NOT NULL,
  reversed_at timestamptz NOT NULL DEFAULT now(),
  reason varchar(40) NOT NULL
);
CREATE INDEX IF NOT EXISTS voucher_redemption_reversal_voucher ON voucher_redemption_reversal(voucher_id);
