-- +goose Up

-- Whether a removal asks for the target's name typed before it is sent: off unless an administrator turns it on.
ALTER TABLE platform.admin_settings ADD COLUMN confirm_by_name boolean NOT NULL DEFAULT false;
