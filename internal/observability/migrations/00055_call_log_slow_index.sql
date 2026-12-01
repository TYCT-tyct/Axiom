-- +goose NO TRANSACTION
-- +goose Up

-- listCalls slower_than_ms from 5000 up (the console's 「慢于 5 秒」): few calls take that long, so the ordered scan reads
-- only those, as call_log_account_fallback_at does for fell_back. A smaller threshold falls back to the account's ordered
-- scan. call_log is partitioned: the parent index is made ON ONLY (invalid until every partition's is attached), each
-- partition's is built concurrently and attached (internal/platform/pg/README.md「在线迁移」). The partitions are those of
-- the baseline (to 2028-12 and the default one); a partition made later by PARTITION OF takes the parent's index itself.
CREATE INDEX IF NOT EXISTS call_log_account_slow_at ON ONLY observability.call_log (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;

CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2026_10_slow_at ON observability.call_log_2026_10 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2026_10_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2026_11_slow_at ON observability.call_log_2026_11 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2026_11_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2026_12_slow_at ON observability.call_log_2026_12 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2026_12_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_01_slow_at ON observability.call_log_2027_01 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_01_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_02_slow_at ON observability.call_log_2027_02 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_02_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_03_slow_at ON observability.call_log_2027_03 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_03_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_04_slow_at ON observability.call_log_2027_04 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_04_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_05_slow_at ON observability.call_log_2027_05 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_05_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_06_slow_at ON observability.call_log_2027_06 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_06_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_07_slow_at ON observability.call_log_2027_07 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_07_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_08_slow_at ON observability.call_log_2027_08 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_08_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_09_slow_at ON observability.call_log_2027_09 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_09_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_10_slow_at ON observability.call_log_2027_10 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_10_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_11_slow_at ON observability.call_log_2027_11 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_11_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2027_12_slow_at ON observability.call_log_2027_12 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2027_12_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_01_slow_at ON observability.call_log_2028_01 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_01_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_02_slow_at ON observability.call_log_2028_02 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_02_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_03_slow_at ON observability.call_log_2028_03 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_03_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_04_slow_at ON observability.call_log_2028_04 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_04_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_05_slow_at ON observability.call_log_2028_05 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_05_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_06_slow_at ON observability.call_log_2028_06 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_06_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_07_slow_at ON observability.call_log_2028_07 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_07_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_08_slow_at ON observability.call_log_2028_08 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_08_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_09_slow_at ON observability.call_log_2028_09 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_09_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_10_slow_at ON observability.call_log_2028_10 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_10_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_11_slow_at ON observability.call_log_2028_11 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_11_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_2028_12_slow_at ON observability.call_log_2028_12 (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_2028_12_slow_at;
CREATE INDEX CONCURRENTLY IF NOT EXISTS call_log_default_slow_at ON observability.call_log_default (account_id, at DESC, id DESC)
    WHERE latency_ms > 5000;
ALTER INDEX observability.call_log_account_slow_at ATTACH PARTITION observability.call_log_default_slow_at;
