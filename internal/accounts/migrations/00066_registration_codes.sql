-- +goose Up

-- Registration redone (docs/domains/accounts.md「登录与会话」「邀请关系」): a new site registers anyone, the address is
-- proved by a mailed code instead of a link, and an operator's registration codes join the users' invite codes. Nothing
-- of the link flow was deployed, so its table and lookups go without a compatibility period.

-- A new site registers openly; the main site the command line makes takes this default. Existing sites keep theirs.
ALTER TABLE accounts.sites ALTER COLUMN registration SET DEFAULT 'open';

-- Whether registration needs a mailed code. NULL is the default in code (off).
ALTER TABLE accounts.site_settings ADD COLUMN registration_email_verification boolean;
GRANT UPDATE(registration_email_verification) ON TABLE accounts.site_settings TO axiom_app;

DROP FUNCTION accounts.registration_tenant(text, bytea);
DROP FUNCTION accounts.registration_request_tenant(uuid);
DROP FUNCTION accounts.invite_tenant(text, text);
DROP TABLE accounts.registration_requests;

-- The code that proves an address, one per (site, address). The address is kept only as its SHA-256: the mail that
-- carries the code is in the outbox, and a registration names the address again. The code itself is kept as a keyed
-- hash, since six digits are found by trying every one against a plain hash. A resend replaces the row; a wrong code
-- counts a failure, and the fifth spends it.
CREATE TABLE accounts.registration_email_codes (
    site_id uuid NOT NULL REFERENCES accounts.sites(id),
    email_hash bytea NOT NULL CHECK (octet_length(email_hash) = 32),
    code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
    sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    failures integer NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND 5),
    PRIMARY KEY (site_id, email_hash)
);
CREATE INDEX registration_email_codes_expiry ON accounts.registration_email_codes (expires_at);
ALTER TABLE accounts.registration_email_codes OWNER TO axiom_owner;
ALTER TABLE accounts.registration_email_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY accounts.registration_email_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY reads ON accounts.registration_email_codes FOR SELECT
    USING ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
CREATE POLICY inserts ON accounts.registration_email_codes FOR INSERT
    WITH CHECK ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
CREATE POLICY updates ON accounts.registration_email_codes FOR UPDATE
    USING ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]))
    WITH CHECK ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
CREATE POLICY deletes ON accounts.registration_email_codes FOR DELETE
    USING ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
GRANT SELECT, INSERT, DELETE ON TABLE accounts.registration_email_codes TO axiom_app;
GRANT UPDATE(code_hash, sent_at, expires_at, failures) ON TABLE accounts.registration_email_codes TO axiom_app;

-- An operator's registration code: only its SHA-256 (120 random bits need no slow hash) and the first four characters
-- the list shows. uses never passes max_uses (NULL: unlimited); a registration takes a use under the row's lock. A
-- revoked code is final: the update policy refuses a revoked row, so neither its uses nor its revocation change again.
CREATE TABLE accounts.registration_codes (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES accounts.sites(id),
    code_hash bytea NOT NULL UNIQUE CHECK (octet_length(code_hash) = 32),
    prefix text NOT NULL CHECK (prefix ~ '^[a-z2-7]{4}$'),
    note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 100),
    max_uses integer CHECK (max_uses BETWEEN 1 AND 100000),
    uses integer NOT NULL DEFAULT 0 CHECK (uses >= 0 AND (max_uses IS NULL OR uses <= max_uses)),
    expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    revoked_at timestamptz
);
CREATE INDEX registration_codes_site_created ON accounts.registration_codes (site_id, created_at DESC, id DESC);
ALTER TABLE accounts.registration_codes OWNER TO axiom_owner;
ALTER TABLE accounts.registration_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY accounts.registration_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY reads ON accounts.registration_codes FOR SELECT
    USING ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
CREATE POLICY inserts ON accounts.registration_codes FOR INSERT
    WITH CHECK ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
CREATE POLICY updates ON accounts.registration_codes FOR UPDATE
    USING (((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[])) AND revoked_at IS NULL)
    WITH CHECK ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]));
GRANT SELECT, INSERT ON TABLE accounts.registration_codes TO axiom_app;
GRANT UPDATE(uses, revoked_at) ON TABLE accounts.registration_codes TO axiom_app;
