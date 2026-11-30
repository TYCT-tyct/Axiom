-- +goose Up

-- listCalls slower_than_ms from 5000 up (the console's 「慢于 5 秒」): few calls take that long, so the ordered scan reads only those,
-- as call_log_account_fallback_at does for fell_back. A smaller threshold falls back to the account's ordered scan.
CREATE INDEX call_log_account_slow_at ON observability.call_log (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
