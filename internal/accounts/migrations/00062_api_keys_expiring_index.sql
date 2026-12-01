-- +goose NO TRANSACTION
-- +goose Up

-- The reminder job reads the keys that expire within three days: only live, enabled keys with an expiry, which this
-- index holds and orders by it, so the scan does not read every key of every account each time it runs.
CREATE INDEX CONCURRENTLY IF NOT EXISTS api_keys_expiring ON accounts.api_keys (expires_at)
    WHERE deleted_at IS NULL AND status = 'active' AND expires_at IS NOT NULL;
