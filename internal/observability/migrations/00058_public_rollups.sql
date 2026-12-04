-- +goose Up

-- What the public models pages show of each model and line, by site (docs/domains/model-pages.md「汇总表」).
-- The usage rollup fills them from the journal in the statement that fills the monitor's, so each call counts once in
-- each. A row is keyed by the endpoint of its line, which names the model it served; a call no line answered (the zero
-- UUID) keeps in public_daily.model the name the client wrote, which is '' on every other row. Each table keeps what the
-- pages read and the rollup deletes the rest (PrunePublic); a record older than its table's keep is not rolled into it.
-- They start empty: the pages show the calls since this migration.

-- By UTC day: the calls whose last attempt was on endpoint_id, with their tokens in parts that add up to them (input,
-- cache reads, cache writes, output), and the counted attempts on it.
-- Kept 400 days: a year of the price trend's cache hits, 90 days of availability, 12 weeks of usage.
CREATE TABLE observability.public_daily (
    site_id uuid NOT NULL,
    day date NOT NULL,
    model text NOT NULL,
    endpoint_id uuid NOT NULL,
    requests bigint NOT NULL,
    successes bigint NOT NULL,
    failures bigint NOT NULL,
    tokens numeric NOT NULL,
    input numeric NOT NULL,
    cache_read numeric NOT NULL,
    cache_write numeric NOT NULL,
    output numeric NOT NULL,
    cache_rate_read numeric NOT NULL,
    cache_rate_input numeric NOT NULL,
    attempts bigint NOT NULL,
    attempt_failures bigint NOT NULL,
    PRIMARY KEY (site_id, day, model, endpoint_id)
);
-- One model's page reads its endpoints' rows, and those of the calls no line answered (the zero UUID).
CREATE INDEX public_daily_endpoint ON observability.public_daily (site_id, endpoint_id, day);

-- By UTC hour and measure (1 first token, 2 hundredths of a token a second, 3 a 500-token reply, 4 a generation), the
-- calls in each latency bin (monitor.go latencyBounds). Kept 31 days.
CREATE TABLE observability.public_speed_hourly (
    site_id uuid NOT NULL,
    hour timestamptz NOT NULL,
    endpoint_id uuid NOT NULL,
    measure smallint NOT NULL CHECK (measure BETWEEN 1 AND 4),
    bin smallint NOT NULL CHECK (bin >= 0),
    calls bigint NOT NULL,
    PRIMARY KEY (site_id, hour, endpoint_id, measure, bin)
);
CREATE INDEX public_speed_hourly_endpoint ON observability.public_speed_hourly (site_id, endpoint_id, hour);

-- By UTC hour, the tokens each endpoint answered: the last 24 hours' traffic share. Kept 48 hours.
CREATE TABLE observability.public_tokens_hourly (
    site_id uuid NOT NULL,
    hour timestamptz NOT NULL,
    endpoint_id uuid NOT NULL,
    tokens numeric NOT NULL,
    PRIMARY KEY (site_id, hour, endpoint_id)
);

-- By UTC day, the calls that succeeded on rescue_endpoint after an attempt on failed_endpoint failed: an incident's
-- 「换到哪条线路重试成功」. Kept 31 days.
CREATE TABLE observability.public_rescues (
    site_id uuid NOT NULL,
    day date NOT NULL,
    failed_endpoint uuid NOT NULL,
    rescue_endpoint uuid NOT NULL,
    calls bigint NOT NULL,
    PRIMARY KEY (site_id, day, failed_endpoint, rescue_endpoint)
);

ALTER TABLE observability.public_daily OWNER TO axiom_owner;
ALTER TABLE observability.public_speed_hourly OWNER TO axiom_owner;
ALTER TABLE observability.public_tokens_hourly OWNER TO axiom_owner;
ALTER TABLE observability.public_rescues OWNER TO axiom_owner;

ALTER TABLE observability.public_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE observability.public_speed_hourly ENABLE ROW LEVEL SECURITY;
ALTER TABLE observability.public_tokens_hourly ENABLE ROW LEVEL SECURITY;
ALTER TABLE observability.public_rescues ENABLE ROW LEVEL SECURITY;
ALTER TABLE ONLY observability.public_daily FORCE ROW LEVEL SECURITY;
ALTER TABLE ONLY observability.public_speed_hourly FORCE ROW LEVEL SECURITY;
ALTER TABLE ONLY observability.public_tokens_hourly FORCE ROW LEVEL SECURITY;
ALTER TABLE ONLY observability.public_rescues FORCE ROW LEVEL SECURITY;

-- The pages read them in the platform scope and name the site themselves: what they publish is every visitor's.
CREATE POLICY platform_only ON observability.public_daily USING (( SELECT platform.in_platform_scope() AS in_platform_scope));
CREATE POLICY platform_only ON observability.public_speed_hourly USING (( SELECT platform.in_platform_scope() AS in_platform_scope));
CREATE POLICY platform_only ON observability.public_tokens_hourly USING (( SELECT platform.in_platform_scope() AS in_platform_scope));
CREATE POLICY platform_only ON observability.public_rescues USING (( SELECT platform.in_platform_scope() AS in_platform_scope));

GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE observability.public_daily TO axiom_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE observability.public_speed_hourly TO axiom_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE observability.public_tokens_hourly TO axiom_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE observability.public_rescues TO axiom_app;
