-- Registration (README.md「注册、登录与会话」): the site's mode and settings from the database, the mailed code that proves an
-- address, the invite codes of users and operators, and the expired codes' cleanup.

-- name: RegistrationSite :one
-- The site a console domain serves when its site is enabled; no row means no such console domain. The registration
-- mode comes from the database so a disabled or closed site cannot be admitted from a stale snapshot.
SELECT t.site_id::uuid AS site_id, t.default_tier_id::uuid AS default_tier_id, t.registration::text AS registration
FROM accounts.registration_site(@domain::text) AS t (site_id, default_tier_id, registration);

-- name: LockRegistrationSettings :one
-- What a registration's transaction decides by, under a share lock on the site row: a change of default tier and the
-- disabling of a tier lock that row first (tiers.go), so the account never joins a disabled tier, and a mode or email
-- check changed meanwhile is the one this registration obeys. NULL email_verification is the default in code.
SELECT s.registration, s.default_tier_id, t.registration_email_verification AS email_verification
FROM accounts.sites s LEFT JOIN accounts.site_settings t ON t.site_id = s.id
WHERE s.id = @site_id FOR SHARE OF s;

-- name: RegistrationEmailVerification :one
SELECT t.registration_email_verification AS email_verification
FROM accounts.sites s LEFT JOIN accounts.site_settings t ON t.site_id = s.id WHERE s.id = @site_id;

-- name: StoreEmailCode :many
-- A new code for the address, or the replacement of one sent at least cooldown seconds ago; no row is a resend inside
-- the cooldown, which keeps the code already sent.
INSERT INTO accounts.registration_email_codes (site_id, email_hash, code_hash, sent_at, expires_at, failures)
VALUES (@site_id, @email_hash, @code_hash, clock_timestamp(), clock_timestamp() + make_interval(secs => @lifetime_seconds::int), 0)
ON CONFLICT (site_id, email_hash) DO UPDATE SET code_hash = excluded.code_hash, sent_at = excluded.sent_at,
    expires_at = excluded.expires_at, failures = 0
WHERE accounts.registration_email_codes.sent_at <= clock_timestamp() - make_interval(secs => @cooldown_seconds::int)
RETURNING true AS stored;

-- name: EmailCodeWait :one
-- How long until the address may be sent another code, in whole seconds rounded up.
SELECT ceil(greatest(extract(epoch FROM sent_at + make_interval(secs => @cooldown_seconds::int) - clock_timestamp()), 0))::int AS wait
FROM accounts.registration_email_codes WHERE site_id = @site_id AND email_hash = @email_hash;

-- name: LockEmailCode :many
-- The address's code as the check of a typed code sees it, locked so two checks count their failures in turn.
SELECT code_hash, failures, expires_at > clock_timestamp() AS unexpired
FROM accounts.registration_email_codes WHERE site_id = @site_id AND email_hash = @email_hash FOR UPDATE;

-- name: CountEmailCodeFailure :one
UPDATE accounts.registration_email_codes SET failures = failures + 1
WHERE site_id = @site_id AND email_hash = @email_hash RETURNING failures;

-- name: SpendEmailCode :execrows
-- The registration's transaction spends the code it checked: none deleted is a code replaced, spent or expired since.
DELETE FROM accounts.registration_email_codes
WHERE site_id = @site_id AND email_hash = @email_hash AND code_hash = @code_hash
    AND expires_at > clock_timestamp() AND failures < 5;

-- name: PurgeEmailCodes :exec
DELETE FROM accounts.registration_email_codes WHERE (site_id, email_hash) IN (
    SELECT site_id, email_hash FROM accounts.registration_email_codes
    WHERE expires_at <= clock_timestamp() ORDER BY expires_at LIMIT 1000
);

-- name: RegistrationInviter :many
-- The user whose invite code it is: an active user of the site. No row is not a user's code.
SELECT id FROM accounts.users WHERE site_id = @site_id AND invite_code = @code AND status = 'active';

-- name: LockRegistrationCode :many
-- An operator's code by its hash, locked so concurrent registrations take its uses one at a time.
SELECT id, max_uses, uses, (revoked_at IS NULL AND (expires_at IS NULL OR expires_at > clock_timestamp()))::boolean AS usable
FROM accounts.registration_codes WHERE site_id = @site_id AND code_hash = @code_hash FOR UPDATE;

-- name: UseRegistrationCode :exec
UPDATE accounts.registration_codes SET uses = @uses WHERE id = @id;

-- name: InsertRegistrationCode :one
INSERT INTO accounts.registration_codes (id, site_id, code_hash, prefix, note, max_uses, expires_at)
VALUES (@id, @site_id, @code_hash, @prefix, @note, sqlc.narg(max_uses), sqlc.narg(expires_at))
RETURNING created_at;

-- name: ListRegistrationCodes :many
-- Newest first; the cursor is the last row's (created_at, id).
SELECT id, prefix, note, max_uses, uses, expires_at, created_at, revoked_at
FROM accounts.registration_codes
WHERE site_id = @site_id
    AND (sqlc.narg(after_at)::timestamptz IS NULL OR (created_at, id) < (sqlc.narg(after_at)::timestamptz, @after_id::uuid))
ORDER BY created_at DESC, id DESC
LIMIT @page_size::int;

-- name: RevokeRegistrationCode :many
UPDATE accounts.registration_codes SET revoked_at = clock_timestamp()
WHERE id = @id AND site_id = @site_id AND revoked_at IS NULL
RETURNING id, prefix, note, max_uses, uses, expires_at, created_at, revoked_at;

-- name: RegistrationCode :many
SELECT id, prefix, note, max_uses, uses, expires_at, created_at, revoked_at
FROM accounts.registration_codes WHERE id = @id AND site_id = @site_id;

-- name: UserEmailTaken :one
SELECT EXISTS (SELECT 1 FROM accounts.users WHERE site_id = @site_id AND email = @email);
