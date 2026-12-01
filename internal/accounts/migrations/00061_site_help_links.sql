-- +goose Up

-- Where the console's help menu sends a site's users: its docs, its status page and a way to contact it (docs/domains/
-- accounts.md「站点设置」). A link is https:// or mailto: and at most 500 characters; NULL is not set, which the console
-- shows as the site's own /docs page for the docs and as no entry for the other two. The columns are new, so no row
-- has a value yet; site_settings has one row per site, so validating in the same transaction holds the lock only
-- briefly.
-- migration-safety: one row per site, and every existing row is NULL in the new columns
ALTER TABLE accounts.site_settings
    ADD COLUMN docs_url text CONSTRAINT site_settings_docs_url_check CHECK (docs_url ~ '^(https://|mailto:)[^[:space:][:cntrl:]]+$' AND char_length(docs_url) <= 500),
    ADD COLUMN status_url text CONSTRAINT site_settings_status_url_check CHECK (status_url ~ '^(https://|mailto:)[^[:space:][:cntrl:]]+$' AND char_length(status_url) <= 500),
    ADD COLUMN contact_url text CONSTRAINT site_settings_contact_url_check CHECK (contact_url ~ '^(https://|mailto:)[^[:space:][:cntrl:]]+$' AND char_length(contact_url) <= 500);
GRANT UPDATE (docs_url, status_url, contact_url) ON TABLE accounts.site_settings TO axiom_app;
