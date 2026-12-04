-- +goose NO TRANSACTION
-- +goose Up

-- The admin's user and account lists (ListUsers, ListAccounts): a search by the start of a name reads the lower-cased
-- names in order, and the team and tier filters read only their accounts newest first, instead of every account of
-- every site. Built without blocking the writes of a table every sign-up adds to (internal/platform/pg/README.md
-- 「在线迁移」).
CREATE INDEX CONCURRENTLY IF NOT EXISTS accounts_name_prefix ON accounts.accounts (lower(name) text_pattern_ops);
CREATE INDEX CONCURRENTLY IF NOT EXISTS accounts_of_tier ON accounts.accounts (tier_id, id DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS accounts_teams ON accounts.accounts (id DESC) WHERE kind = 'organization';
