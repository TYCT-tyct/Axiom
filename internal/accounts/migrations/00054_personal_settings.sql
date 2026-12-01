-- +goose Up

-- The settings page's personal scope (docs/domains/accounts.md「设置页」): when the password was last set, two more
-- notification switches, and a workspace's description, icon and colour.

-- NULL is a password set before this column existed; the next change records it. The only writer is SetPassword.
ALTER TABLE accounts.users ADD COLUMN password_changed_at timestamptz;
GRANT UPDATE(password_changed_at) ON TABLE accounts.users TO axiom_app;

-- Both default on, as the other switches do; a user with no preferences row gets the defaults in code.
ALTER TABLE accounts.notification_preferences
    ADD COLUMN new_location boolean NOT NULL DEFAULT true,
    ADD COLUMN key_leak boolean NOT NULL DEFAULT true;
GRANT UPDATE(new_location), UPDATE(key_leak) ON TABLE accounts.notification_preferences TO axiom_app;

-- A sign-in from a network the user has not signed in from before is a notice of its own kind.
-- Added NOT VALID and validated in 00058, so the table is not scanned under the strong lock the ADD would take.
ALTER TABLE accounts.user_notices DROP CONSTRAINT user_notices_kind_check;
ALTER TABLE accounts.user_notices ADD CONSTRAINT user_notices_kind_check CHECK (kind = ANY (ARRAY['low_balance', 'top_up', 'factor_changed', 'spend_anomaly', 'site_payment_changed', 'new_location'])) NOT VALID;

-- Display only: neither admission nor billing reads them. An empty string is "not set"; the icon is a name from the
-- console's own icon set and the colour a #rrggbb value, so the console never renders an arbitrary string as markup.
-- The checks are added NOT VALID and validated in 00065, so the table is not scanned under the strong lock inline
-- CHECKs would take.
ALTER TABLE accounts.workspaces
    ADD COLUMN description text NOT NULL DEFAULT '',
    ADD COLUMN icon text NOT NULL DEFAULT '',
    ADD COLUMN color text NOT NULL DEFAULT '';
ALTER TABLE accounts.workspaces
    ADD CONSTRAINT workspaces_description_check CHECK (char_length(description) <= 500) NOT VALID,
    ADD CONSTRAINT workspaces_icon_check CHECK (icon ~ '^[a-z0-9-]{0,40}$') NOT VALID,
    ADD CONSTRAINT workspaces_color_check CHECK (color ~ '^(#[0-9a-f]{6})?$') NOT VALID;
GRANT UPDATE(description), UPDATE(icon), UPDATE(color) ON TABLE accounts.workspaces TO axiom_app;
