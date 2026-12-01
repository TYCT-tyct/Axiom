-- +goose Up

-- A key's expiry can be changed after it is made (docs/domains/accounts.md「API key」). The table's checks still hold:
-- a management key cannot lose its expiry.
GRANT UPDATE(expires_at) ON TABLE accounts.api_keys TO axiom_app;
