-- +goose Up

-- What visitors tell the site from the models pages (docs/domains/model-pages.md「反馈」): a missing model, a missing
-- language, or a number that is wrong. network is the sender's address grouped as the per-address limits group it
-- (clientip.Group), which the hourly limit counts; account_id is set when the sender was signed in. Written in the site's
-- scope, read only by the platform's administrators.
CREATE TABLE accounts.feedback (
    id uuid PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    site_id uuid NOT NULL REFERENCES accounts.sites(id),
    account_id uuid,
    network inet NOT NULL,
    kind text NOT NULL CHECK (kind IN ('model', 'language', 'data')),
    text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 2000),
    page text CHECK (char_length(page) BETWEEN 1 AND 500),
    model_id text CHECK (char_length(model_id) BETWEEN 1 AND 200)
);
CREATE INDEX feedback_network ON accounts.feedback (site_id, network, at);
ALTER TABLE accounts.feedback OWNER TO axiom_owner;
ALTER TABLE accounts.feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY accounts.feedback FORCE ROW LEVEL SECURITY;
CREATE POLICY reads ON accounts.feedback FOR SELECT
    USING ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
CREATE POLICY inserts ON accounts.feedback FOR INSERT
    WITH CHECK ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
GRANT SELECT, INSERT ON TABLE accounts.feedback TO axiom_app;
