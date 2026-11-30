-- +goose Up

-- Old records and spill entries have no named-preset attribution.
ALTER TABLE observability.call_log ADD COLUMN preset_slug text;
