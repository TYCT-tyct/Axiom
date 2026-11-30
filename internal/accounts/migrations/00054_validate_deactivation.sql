-- +goose Up

-- 00053 added the checks NOT VALID; VALIDATE takes only SHARE UPDATE EXCLUSIVE, so sign-ins and calls go on while it
-- checks the rows already there (internal/platform/pg/README.md「在线迁移」).
ALTER TABLE accounts.users VALIDATE CONSTRAINT users_deactivated_check;
ALTER TABLE accounts.accounts VALIDATE CONSTRAINT accounts_deactivated_check;
