-- +goose Up

-- 00054 added the workspace display checks NOT VALID; VALIDATE takes only SHARE UPDATE EXCLUSIVE, so workspaces go on
-- being read and written while it checks the rows already there (internal/platform/pg/README.md「在线迁移」).
ALTER TABLE accounts.workspaces VALIDATE CONSTRAINT workspaces_description_check;
ALTER TABLE accounts.workspaces VALIDATE CONSTRAINT workspaces_icon_check;
ALTER TABLE accounts.workspaces VALIDATE CONSTRAINT workspaces_color_check;
