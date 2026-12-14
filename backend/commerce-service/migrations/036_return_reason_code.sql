-- D-85: the customer picks a reason category; free text stays as the detail.
ALTER TABLE order_return_request ADD COLUMN IF NOT EXISTS reason_code varchar(30)
  CHECK(reason_code IS NULL OR reason_code IN ('MISSING_ITEMS','WRONG_ITEM','DAMAGED','NOT_AS_DESCRIBED','CHANGE_OF_MIND'));
