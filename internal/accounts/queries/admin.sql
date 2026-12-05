-- What the admin API reads and writes of sites, users and accounts (README.md「管理接口」). They run in the platform
-- scope, which sees every tenant.

-- name: LockSite :many
-- Takes the site's turn, so two changes to its settings are applied one after the other and each audit entry names
-- the values it really replaced.
SELECT id FROM accounts.sites WHERE id = @id FOR NO KEY UPDATE;

-- name: ReadSiteSettings :many
-- A site with no settings row has none of its own; a site that does not exist has no row at all. A length of 0 is unset:
-- the table's bounds keep a set one at 5 minutes or more.
SELECT coalesce(extract(epoch FROM t.console_idle_timeout)::bigint, 0)::bigint AS console_idle_seconds,
    coalesce(extract(epoch FROM t.console_max_age)::bigint, 0)::bigint AS console_max_age_seconds,
    coalesce(extract(epoch FROM t.admin_idle_timeout)::bigint, 0)::bigint AS admin_idle_seconds,
    coalesce(extract(epoch FROM t.admin_max_age)::bigint, 0)::bigint AS admin_max_age_seconds,
    t.new_key_daily_limit, t.model_prices_public, p.preference AS billing_preference,
    t.docs_url, t.status_url, t.contact_url
FROM accounts.sites s
LEFT JOIN accounts.site_settings t ON t.site_id = s.id
LEFT JOIN accounts.site_billing_preferences p ON p.site_id = s.id
WHERE s.id = @site_id;

-- name: WriteSiteSettings :exec
-- Replaces the site's own values; a NULL is a value left out, which falls back to the default in code. The attempt
-- limits belong to their own admin resource and are left as they are.
INSERT INTO accounts.site_settings (site_id, console_idle_timeout, console_max_age, admin_idle_timeout, admin_max_age,
    new_key_daily_limit, model_prices_public, docs_url, status_url, contact_url)
VALUES (@site_id, make_interval(secs => sqlc.narg(console_idle_seconds)::bigint),
    make_interval(secs => sqlc.narg(console_max_age_seconds)::bigint),
    make_interval(secs => sqlc.narg(admin_idle_seconds)::bigint),
    make_interval(secs => sqlc.narg(admin_max_age_seconds)::bigint), sqlc.narg(new_key_daily_limit)::bigint,
    sqlc.narg(model_prices_public)::boolean, sqlc.narg(docs_url)::text, sqlc.narg(status_url)::text,
    sqlc.narg(contact_url)::text)
ON CONFLICT (site_id) DO UPDATE SET console_idle_timeout = excluded.console_idle_timeout,
    console_max_age = excluded.console_max_age, admin_idle_timeout = excluded.admin_idle_timeout,
    admin_max_age = excluded.admin_max_age, new_key_daily_limit = excluded.new_key_daily_limit,
    model_prices_public = excluded.model_prices_public, docs_url = excluded.docs_url,
    status_url = excluded.status_url, contact_url = excluded.contact_url;

-- name: ClearSiteBillingPreference :exec
-- No row means the code default; deleting is how a site goes back to it.
DELETE FROM accounts.site_billing_preferences WHERE site_id = @site_id;

-- name: SetSiteBillingPreference :exec
-- The site's default order for accounts that have not chosen one. Kept apart from WriteSiteSettings because it lives in
-- its own table, which an account may read in its own scope.
INSERT INTO accounts.site_billing_preferences (site_id, preference) VALUES (@site_id, @preference)
ON CONFLICT (site_id) DO UPDATE SET preference = excluded.preference;

-- name: CutSessions :exec
-- A site that shortens its sessions writes the shorter lifetimes into the ones already made, so that loosening it again
-- later does not bring back a session the shorter ones ended, even one that made no request in between. least() only
-- shortens: loosening leaves every session as it was.
UPDATE accounts.sessions
SET expires_at = least(expires_at, created_at + make_interval(secs => @max_age_seconds::bigint)),
    idle_timeout = least(idle_timeout, make_interval(secs => @idle_seconds::bigint))
WHERE site_id = @site_id AND surface = @surface AND revoked_at IS NULL AND expires_at > now()
    AND (created_at + make_interval(secs => @max_age_seconds::bigint) < expires_at
        OR make_interval(secs => @idle_seconds::bigint) < idle_timeout);

-- name: ListTiers :many
SELECT t.id, t.name, t.disabled, s.default_tier_id = t.id AS is_default
FROM accounts.tiers t JOIN accounts.sites s ON s.id = t.site_id WHERE t.site_id = @site_id ORDER BY t.name, t.id;

-- name: ListUsers :many
-- Newest first: an ID is a UUIDv7, so its order is the order of making, and a page starts after the last ID of the one
-- before. The prefix is matched literally (its % and _ are escaped by the caller) against the lower-cased email. A user
-- who deactivated is also disabled, so the three states are told apart by deactivated_at: active, disabled (by an
-- administrator, not deactivated) and deactivated. The search is a prefix escaped the same way, of the email or of the
-- user's name (their own account's), each through its own index; the union is at most what the prefix matches.
-- Last active reads the live sessions through sessions_live_of_user and the account's keys through their account index,
-- so a signed-out session no longer counts; the roles are the unrevoked grants through platform_grants_held.
SELECT u.id, u.account_id, u.site_id, u.email, u.status, (u.mfa_enabled_at IS NOT NULL)::boolean AS mfa,
    a.tier_id, t.name AS tier_name, uuid_extract_timestamp(u.id)::timestamptz AS created_at, u.deactivated_at,
    a.name AS display_name,
    greatest(
        (SELECT max(s.last_seen_at) FROM accounts.sessions s
            WHERE s.user_id = u.id AND s.site_id = u.site_id AND s.revoked_at IS NULL),
        (SELECT max(k.last_used_at) FROM accounts.api_keys k WHERE k.account_id = u.account_id AND k.site_id = u.site_id)
    )::timestamptz AS last_active_at,
    ARRAY(SELECT r.name FROM accounts.platform_grants g JOIN accounts.roles r ON r.id = g.role_id
        WHERE g.user_id = u.id AND g.site_id = u.site_id AND g.revoked_at IS NULL ORDER BY r.name)::text[] AS platform_roles
FROM accounts.users u
JOIN accounts.accounts a ON a.site_id = u.site_id AND a.id = u.account_id
JOIN accounts.tiers t ON t.site_id = a.site_id AND t.id = a.tier_id
WHERE (sqlc.narg(site_id)::uuid IS NULL OR u.site_id = sqlc.narg(site_id))
    AND (sqlc.narg(email_prefix)::text IS NULL OR u.email LIKE sqlc.narg(email_prefix) || '%')
    AND (sqlc.narg(search)::text IS NULL OR u.id IN (
        SELECT su.id FROM accounts.users su WHERE su.email LIKE sqlc.narg(search) || '%'
        UNION
        SELECT su.id FROM accounts.accounts sa JOIN accounts.users su ON su.account_id = sa.id
        WHERE lower(sa.name) LIKE sqlc.narg(search) || '%'))
    AND (sqlc.narg(status)::text IS NULL
        OR (sqlc.narg(status)::text = 'active' AND u.status = 'active')
        OR (sqlc.narg(status)::text = 'disabled' AND u.status = 'disabled' AND u.deactivated_at IS NULL)
        OR (sqlc.narg(status)::text = 'deactivated' AND u.deactivated_at IS NOT NULL))
    AND (sqlc.narg(after)::uuid IS NULL OR u.id < sqlc.narg(after))
ORDER BY u.id DESC
LIMIT @page_size::int;

-- name: ListAccounts :many
-- Newest first, in pages, as ListUsers. The search is an escaped prefix of the lower-cased name or of the email of the
-- user whose own account it is, each through its own index. A team filter reads accounts_teams, a tier filter
-- accounts_of_tier. Keys are those not deleted, as CountKeys counts them for the limit.
SELECT a.id, a.site_id, a.name, a.kind, a.status, a.tier_id, t.name AS tier_name,
    uuid_extract_timestamp(a.id)::timestamptz AS created_at, a.deactivated_at,
    (SELECT count(*) FROM accounts.api_keys k WHERE k.account_id = a.id AND k.site_id = a.site_id AND k.deleted_at IS NULL)::bigint AS keys,
    (SELECT count(*) FROM accounts.members m WHERE m.account_id = a.id AND m.site_id = a.site_id)::bigint AS members
FROM accounts.accounts a
JOIN accounts.tiers t ON t.site_id = a.site_id AND t.id = a.tier_id
WHERE (sqlc.narg(site_id)::uuid IS NULL OR a.site_id = sqlc.narg(site_id))
    AND (sqlc.narg(kind)::text IS NULL OR a.kind = sqlc.narg(kind))
    AND (sqlc.narg(tier_id)::uuid IS NULL OR a.tier_id = sqlc.narg(tier_id))
    AND (sqlc.narg(search)::text IS NULL OR a.id IN (
        SELECT sa.id FROM accounts.accounts sa WHERE lower(sa.name) LIKE sqlc.narg(search) || '%'
        UNION
        SELECT su.account_id FROM accounts.users su WHERE su.email LIKE sqlc.narg(search) || '%'))
    AND (sqlc.narg(after)::uuid IS NULL OR a.id < sqlc.narg(after))
ORDER BY a.id DESC
LIMIT @page_size::int;

-- name: ListWorkspacesOf :many
-- Every workspace of each (site, account) pair, deleted ones included, through the (site_id, account_id, id) key: what
-- billing sums the accounts' spending over, as ListAccountWorkspaces gives it for one, each with the site and account
-- that own it.
SELECT w.site_id, w.account_id, w.id FROM accounts.workspaces w
WHERE (w.site_id, w.account_id) IN (SELECT unnest(@sites::uuid[]), unnest(@accounts::uuid[]));

-- name: ReadAccount :many
-- The account with its tier and its owner: in M1 an account is a person's own, so the owner is its one member. The
-- owner's status is the sign-in switch the admin's account page shows beside the account's call switch.
SELECT a.id, a.site_id, a.name, a.kind, a.status, a.tier_id, t.name AS tier_name,
    uuid_extract_timestamp(a.id)::timestamptz AS created_at, o.id AS owner_id, o.email AS owner_email,
    o.status AS owner_status, a.deactivated_at
FROM accounts.accounts a
JOIN accounts.tiers t ON t.site_id = a.site_id AND t.id = a.tier_id
JOIN LATERAL (
    SELECT u.id, u.email, u.status FROM accounts.members m
    JOIN accounts.users u ON u.site_id = m.site_id AND u.account_id = m.user_account_id AND u.id = m.user_id
    JOIN accounts.roles r ON r.id = m.role_id
    WHERE m.account_id = a.id
    ORDER BY (r.name = 'owner') DESC, m.user_id
    LIMIT 1) o ON true
WHERE a.id = @id;

-- name: ReadSiteKeyLimits :one
-- The site's own limits on the call keys of an account (a NULL is not set); no row means no such site.
SELECT t.max_keys_per_account, t.key_creations_per_hour
FROM accounts.sites s LEFT JOIN accounts.site_settings t ON t.site_id = s.id WHERE s.id = @site_id;

-- name: WriteSiteKeyLimits :exec
-- Replaces the site's own limits on keys and leaves its other settings as they are, so the settings the admin API
-- replaces whole cannot take these along.
INSERT INTO accounts.site_settings (site_id, max_keys_per_account, key_creations_per_hour)
VALUES (@site_id, sqlc.narg(max_keys)::integer, sqlc.narg(creations_per_hour)::integer)
ON CONFLICT (site_id) DO UPDATE SET max_keys_per_account = excluded.max_keys_per_account,
    key_creations_per_hour = excluded.key_creations_per_hour;

-- name: ReadAccountKeyLimits :one
-- The account's own limits and its site's, which it falls back to; no row means no such account.
SELECT a.site_id, a.max_keys, a.key_creations_per_hour, t.max_keys_per_account AS site_max_keys,
    t.key_creations_per_hour AS site_creations_per_hour
FROM accounts.accounts a LEFT JOIN accounts.site_settings t ON t.site_id = a.site_id WHERE a.id = @account_id;

-- name: WriteAccountKeyLimits :exec
UPDATE accounts.accounts SET max_keys = sqlc.narg(max_keys)::integer, key_creations_per_hour = sqlc.narg(creations_per_hour)::integer
WHERE id = @account_id;

-- name: ReadLoginLimits :one
SELECT t.ip_attempt_burst, t.ip_attempts_per_minute, t.email_sign_in_failures, t.user_code_failures, t.challenge_code_attempts
FROM accounts.sites s LEFT JOIN accounts.site_settings t ON t.site_id=s.id WHERE s.id = @site_id;

-- name: WriteLoginLimits :exec
INSERT INTO accounts.site_settings(site_id,ip_attempt_burst,ip_attempts_per_minute,email_sign_in_failures,user_code_failures,challenge_code_attempts)
VALUES(@site_id,sqlc.narg(ip_attempt_burst),sqlc.narg(ip_attempts_per_minute),sqlc.narg(email_sign_in_failures),sqlc.narg(user_code_failures),sqlc.narg(challenge_code_attempts))
ON CONFLICT(site_id) DO UPDATE SET ip_attempt_burst=excluded.ip_attempt_burst,ip_attempts_per_minute=excluded.ip_attempts_per_minute,
 email_sign_in_failures=excluded.email_sign_in_failures,user_code_failures=excluded.user_code_failures,challenge_code_attempts=excluded.challenge_code_attempts;

-- name: ReadSiteRegistration :many
-- A site's registration mode from its row and its own anti-abuse values; a NULL value is the default in code.
SELECT s.registration, t.registration_human_check, t.registration_human_check_bits,
    t.registration_domain_burst, t.registration_domain_per_hour,
    t.registration_domain_allow, t.registration_domain_deny, t.registration_email_verification
FROM accounts.sites s LEFT JOIN accounts.site_settings t ON t.site_id = s.id WHERE s.id = @site_id;

-- name: WriteSiteRegistrationMode :exec
UPDATE accounts.sites SET registration = @registration WHERE id = @site_id;

-- name: WriteSiteRegistrationSettings :exec
-- Replaces only the open-registration values, so the settings and login limits the admin API replaces whole cannot
-- take them along.
INSERT INTO accounts.site_settings (site_id, registration_human_check, registration_human_check_bits,
    registration_domain_burst, registration_domain_per_hour, registration_domain_allow, registration_domain_deny,
    registration_email_verification)
VALUES (@site_id, @human_check, @human_check_bits, @domain_burst, @domain_per_hour,
    @domain_allow::text[], @domain_deny::text[], @email_verification)
ON CONFLICT (site_id) DO UPDATE SET registration_human_check = excluded.registration_human_check,
    registration_human_check_bits = excluded.registration_human_check_bits,
    registration_domain_burst = excluded.registration_domain_burst,
    registration_domain_per_hour = excluded.registration_domain_per_hour,
    registration_domain_allow = excluded.registration_domain_allow,
    registration_domain_deny = excluded.registration_domain_deny,
    registration_email_verification = excluded.registration_email_verification;
