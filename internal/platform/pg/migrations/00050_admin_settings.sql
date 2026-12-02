-- +goose Up

-- Platform-wide switches of the admin console: one row, written by the platform scope alone (#1006).
CREATE TABLE platform.admin_settings (
    id uuid PRIMARY KEY,
    reason_required boolean NOT NULL DEFAULT false,
    CONSTRAINT admin_settings_id_check CHECK (id = '00000000-0000-0000-0000-000000000000'::uuid)
);

ALTER TABLE platform.admin_settings OWNER TO axiom_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE platform.admin_settings TO axiom_app;
ALTER TABLE platform.admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.admin_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_only ON platform.admin_settings USING ((SELECT platform.in_platform_scope()));
