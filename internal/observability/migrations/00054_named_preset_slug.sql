-- +goose Up

-- Old records and spill entries have no named-preset attribution. The slug has the shape accounts.presets allows.
ALTER TABLE observability.call_log ADD COLUMN preset_slug text
    CONSTRAINT call_log_preset_slug_check CHECK (preset_slug ~ '^[a-zA-Z0-9_-]{1,100}$');
