-- Registering again for a PENDING email used to overwrite the account's password and cancel the earlier link,
-- so a stranger could replace what the mailbox owner had just registered. Each link now carries its own registration.
ALTER TABLE one_time_token ADD COLUMN pending_password_hash varchar;
ALTER TABLE one_time_token ADD COLUMN pending_display_name varchar;
