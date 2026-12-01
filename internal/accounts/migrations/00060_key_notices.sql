-- +goose Up

-- Two reminders about an API key (docs/domains/accounts.md「用户提醒与站内公告」): it is about to expire, and its text was
-- found in public. The first has a switch of its own, on by default like the others; a user with no preferences row gets
-- the default in code.
-- The kind check is added NOT VALID and validated in 00064, so the table is not scanned under the strong lock the ADD
-- would take.
ALTER TABLE accounts.user_notices DROP CONSTRAINT user_notices_kind_check;
ALTER TABLE accounts.user_notices ADD CONSTRAINT user_notices_kind_check CHECK (kind = ANY (ARRAY['low_balance', 'top_up', 'factor_changed', 'spend_anomaly', 'site_payment_changed', 'new_location', 'key_expiring', 'key_leaked'])) NOT VALID;

ALTER TABLE accounts.notification_preferences ADD COLUMN key_expiring boolean NOT NULL DEFAULT true;
GRANT UPDATE(key_expiring) ON TABLE accounts.notification_preferences TO axiom_app;
