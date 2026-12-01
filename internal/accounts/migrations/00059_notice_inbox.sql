-- +goose Up

-- The in-app inbox (docs/domains/accounts.md「站内信箱」): a user's notices are the rows already in user_notices, so what
-- the inbox adds is when a user read one, which kinds the user keeps out of the inbox, and which announcements the
-- user read. Every column is nullable or has a constant default, so nothing rewrites the table.

-- NULL is unread. The only writer is the user's own mark, which keeps the first time.
ALTER TABLE accounts.user_notices ADD COLUMN read_at timestamptz;
GRANT UPDATE(read_at) ON TABLE accounts.user_notices TO axiom_app;

-- The kinds the user has switched off in the inbox. A set of kinds rather than one column per kind: a kind that is
-- added later shows in every inbox until its user turns it off, with no migration. Empty is everything on.
ALTER TABLE accounts.notification_preferences ADD COLUMN inbox_off text[] NOT NULL DEFAULT '{}';
GRANT UPDATE(inbox_off) ON TABLE accounts.notification_preferences TO axiom_app;

-- An announcement belongs to its site, so what a user read is a mark beside it, not a copy: the announcement is never
-- written per user. Marks are never changed or deleted, and a repeated mark changes nothing.
CREATE TABLE accounts.announcement_reads (
    user_id uuid NOT NULL,
    announcement_id uuid NOT NULL REFERENCES accounts.announcements(id),
    site_id uuid NOT NULL,
    account_id uuid NOT NULL,
    read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, announcement_id),
    FOREIGN KEY (site_id, account_id, user_id) REFERENCES accounts.users(site_id, account_id, id)
);
ALTER TABLE accounts.announcement_reads OWNER TO axiom_owner;
ALTER TABLE accounts.announcement_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY accounts.announcement_reads FORCE ROW LEVEL SECURITY;

CREATE POLICY reads ON accounts.announcement_reads FOR SELECT
    USING ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]) OR account_id = ANY ((SELECT platform.allowed_accounts())::uuid[]));
CREATE POLICY inserts ON accounts.announcement_reads FOR INSERT
    WITH CHECK ((SELECT platform.in_platform_scope()) OR site_id = ANY ((SELECT platform.allowed_sites())::uuid[]) OR account_id = ANY ((SELECT platform.allowed_accounts())::uuid[]));

GRANT SELECT, INSERT ON TABLE accounts.announcement_reads TO axiom_app;
