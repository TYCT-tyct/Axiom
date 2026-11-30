-- +goose Up

-- The default rule for observability.archive_lag, shaped like the baseline's: no channel until an administrator binds
-- one. Skipped when the kind already has a rule (an administrator may have added one first) or the id is taken, so it
-- is safe to repeat. rev moves so an editor holding the old revision is refused instead of dropping the rule.
-- migration-safety: alert_configuration is a one-row table (singleton), so the update touches one row
UPDATE observability.alert_configuration
SET rev = rev + 1,
    body = jsonb_set(body, '{rules}', (body -> 'rules') || jsonb_build_array(jsonb_build_object(
        'id', 'archive-lag', 'kind', 'observability.archive_lag', 'channel', '', 'quiet_end', 0, 'threshold', 1,
        'quiet_start', 0, 'repeat_seconds', 0, 'duration_seconds', 0, 'minimum_severity', 'warning')))
WHERE singleton
  AND NOT EXISTS (SELECT FROM jsonb_array_elements(body -> 'rules') r WHERE r ->> 'kind' = 'observability.archive_lag' OR r ->> 'id' = 'archive-lag');
