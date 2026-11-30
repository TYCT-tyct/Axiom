-- +goose Up

-- An account's choice of what a call does when an attempt fails (docs/domains/routing.md「账户的失败换线路」): whether
-- another line is tried, and how long an attempt may wait for its upstream to begin answering. No row is the default:
-- failover on, the gateway's own wait. Every change takes the next version, which a page names to change it.
CREATE TABLE routing.account_failover (
    account_id uuid PRIMARY KEY,
    site_id uuid NOT NULL,
    fallbacks boolean NOT NULL,
    timeout_seconds integer CHECK (timeout_seconds BETWEEN 1 AND 60),
    version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_by uuid,
    updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE routing.account_failover OWNER TO axiom_owner;
ALTER TABLE routing.account_failover ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY routing.account_failover FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant ON routing.account_failover
    USING ((SELECT platform.in_platform_scope()) OR account_id = ANY ((SELECT platform.allowed_accounts())::uuid[]))
    WITH CHECK ((SELECT platform.in_platform_scope()) OR account_id = ANY ((SELECT platform.allowed_accounts())::uuid[]));

GRANT SELECT, INSERT ON TABLE routing.account_failover TO axiom_app;
GRANT UPDATE (fallbacks, timeout_seconds, version, updated_by, updated_at) ON TABLE routing.account_failover TO axiom_app;
