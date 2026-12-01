-- +goose Up

-- 00051 added the kind check NOT VALID; VALIDATE takes only SHARE UPDATE EXCLUSIVE, so the ledger is written while it
-- checks the rows already there (internal/platform/pg/README.md「在线迁移」).
ALTER TABLE billing.transactions VALIDATE CONSTRAINT transactions_kind_check;
