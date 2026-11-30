-- +goose Up

-- A user who deactivated their account (docs/domains/accounts.md「停用与注销」): when, on the personal account and on the
-- user. A deactivated row stays disabled for good, which the checks hold even against an admin's switch. They are added
-- NOT VALID and checked by 00056, so they take no scan under the strong lock (internal/platform/pg/README.md「在线迁移」);
-- every existing row has no time yet. accounts is altered before users, the order registration inserts them in, so the
-- two cannot wait on each other's lock.
ALTER TABLE accounts.accounts ADD COLUMN deactivated_at timestamptz,
    ADD CONSTRAINT accounts_deactivated_check CHECK (deactivated_at IS NULL OR status = 'disabled') NOT VALID;
ALTER TABLE accounts.users ADD COLUMN deactivated_at timestamptz,
    ADD CONSTRAINT users_deactivated_check CHECK (deactivated_at IS NULL OR status = 'disabled') NOT VALID;
GRANT UPDATE (deactivated_at) ON TABLE accounts.accounts TO axiom_app;
GRANT UPDATE (deactivated_at) ON TABLE accounts.users TO axiom_app;
