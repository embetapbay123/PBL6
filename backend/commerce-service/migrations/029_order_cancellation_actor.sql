ALTER TABLE order_status_history
  ADD COLUMN cancellation_actor_kind varchar(12)
    CHECK (cancellation_actor_kind IS NULL OR
           (to_status = 'CANCELLED' AND cancellation_actor_kind IN ('CUSTOMER', 'STORE')));
