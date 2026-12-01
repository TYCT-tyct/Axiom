-- +goose Up

-- Old records and spill entries have no named-preset attribution. The slug has the shape accounts.presets allows.
-- The check is added NOT VALID and validated in 00057, so the call log's partitions are not scanned under the strong
-- lock an inline CHECK would take.
ALTER TABLE observability.call_log ADD COLUMN preset_slug text;
ALTER TABLE observability.call_log ADD CONSTRAINT call_log_preset_slug_check CHECK (preset_slug ~ '^[a-zA-Z0-9_-]{1,100}$') NOT VALID;
