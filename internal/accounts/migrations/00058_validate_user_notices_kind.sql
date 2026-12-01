-- +goose Up

-- 00054 added user_notices_kind_check NOT VALID; VALIDATE takes only SHARE UPDATE EXCLUSIVE, so notices go on being
-- written while it checks the rows already there (internal/platform/pg/README.md「在线迁移」).
ALTER TABLE accounts.user_notices VALIDATE CONSTRAINT user_notices_kind_check;
