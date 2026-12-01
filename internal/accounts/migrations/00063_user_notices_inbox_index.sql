-- +goose NO TRANSACTION
-- +goose Up

-- The inbox lists one user's notices newest first, by the same (time, ID) position every ordered page uses, and the
-- unread count reads the same rows. user_notices holds a month of every user's notices, so the index is built without
-- blocking their writes (internal/platform/pg/README.md「在线迁移」).
CREATE INDEX CONCURRENTLY IF NOT EXISTS user_notices_inbox ON accounts.user_notices (user_id, at DESC, id DESC);
