-- +goose Up

-- The time to first token of an account's calls, by the same hour and group as usage_hourly and by latency bin
-- (monitor.go latencyBounds), so a median over any window and filter is read from summed bins, not from medians. A call
-- from before this migration has no row: a window that reaches back past it states the median of the calls since
-- (docs/domains/observability.md「用量统计」).
CREATE TABLE observability.usage_first_token_hourly (
    account_id uuid NOT NULL,
    hour timestamptz NOT NULL,
    site_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    key_id uuid NOT NULL,
    model text NOT NULL,
    bin smallint NOT NULL CHECK (bin >= 0),
    calls bigint NOT NULL,
    PRIMARY KEY (account_id, hour, site_id, workspace_id, key_id, model, bin)
);

ALTER TABLE observability.usage_first_token_hourly OWNER TO axiom_owner;
ALTER TABLE observability.usage_first_token_hourly ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY observability.usage_first_token_hourly FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON observability.usage_first_token_hourly FOR SELECT USING ((( SELECT platform.in_platform_scope() AS in_platform_scope) OR (site_id = ANY (( SELECT platform.allowed_sites() AS allowed_sites)::uuid[])) OR (account_id = ANY (( SELECT platform.allowed_accounts() AS allowed_accounts)::uuid[]))));
CREATE POLICY writer ON observability.usage_first_token_hourly USING (( SELECT platform.in_platform_scope() AS in_platform_scope));
GRANT SELECT,INSERT,UPDATE ON TABLE observability.usage_first_token_hourly TO axiom_app;
