-- +goose Up

-- 00054 added call_log_preset_slug_check NOT VALID; VALIDATE takes only SHARE UPDATE EXCLUSIVE, so calls go on being
-- recorded while it checks the rows already there (internal/platform/pg/README.md「在线迁移」).
ALTER TABLE observability.call_log VALIDATE CONSTRAINT call_log_preset_slug_check;
