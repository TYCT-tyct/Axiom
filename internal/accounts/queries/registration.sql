-- Registration (README.md「注册、登录与会话」): the site's mode and settings from the database, the mailed code that proves an
-- address, the invite codes of users and operators, and the expired codes' cleanup.

-- name: RegistrationSite :one
-- The site a console domain serves when its site is enabled; no row means no such console domain. The registration
-- mode comes from the database so a disabled or closed site cannot be admitted from a stale snapshot.
SELECT t.site_id::uuid AS site_id, t.default_tier_id::uuid AS default_tier_id, t.registration::text AS registration
FROM accounts.registration_site(@domain::text) AS t (site_id, default_tier_id, registration);

-- name: LockRegistrationSite :exec
-- A registration's transaction takes a share lock on the site row first: an administrator's change of mode or email
-- check and a change of default tier lock it too (admin.go, tiers.go), so what RegistrationSettings reads next, in a
-- statement of its own, is what every committed change left, and the account never joins a disabled tier.
SELECT 1 FROM accounts.sites WHERE id = @site_id FOR SHARE;

-- name: RegistrationSettings :one
-- What a registration decides by. NULL email_verification is the default in code. Read after LockRegistrationSite in a
-- statement of its own: a read joined to the locking statement would see the settings row as the statement began.
SELECT s.registration, s.default_tier_id, t.registration_email_verification AS email_verification
FROM accounts.sites s LEFT JOIN accounts.site_settings t ON t.site_id = s.id WHERE s.id = @site_id;

-- name: StoreEmailCodeRequest :many
-- A request for the address's code, or the replacement of one asked for at least cooldown seconds ago; no row is a
-- request inside the cooldown. A replacement drops the current code at once, keeping its hash until the mail job has
-- drawn a different one, and opens the address again (used_at) for a registration.
INSERT INTO accounts.registration_email_codes (site_id, email_hash, id, email, language, sent_at, expires_at)
VALUES (@site_id, @email_hash, @id, @email, @language, clock_timestamp(),
    clock_timestamp() + make_interval(secs => @lifetime_seconds::int))
ON CONFLICT (site_id, email_hash) DO UPDATE SET id = excluded.id, email = excluded.email, language = excluded.language,
    previous_code_hash = coalesce(accounts.registration_email_codes.code_hash, accounts.registration_email_codes.previous_code_hash),
    code_hash = NULL, sent_at = excluded.sent_at, expires_at = excluded.expires_at, failures = 0, used_at = NULL
WHERE accounts.registration_email_codes.sent_at <= clock_timestamp() - make_interval(secs => @cooldown_seconds::int)
RETURNING id;

-- name: EmailCodeWait :one
-- How long until the address may be sent another code, in whole seconds rounded up.
SELECT ceil(greatest(extract(epoch FROM sent_at + make_interval(secs => @cooldown_seconds::int) - clock_timestamp()), 0))::int AS wait
FROM accounts.registration_email_codes WHERE site_id = @site_id AND email_hash = @email_hash;

-- name: LockEmailCodeRequest :many
-- The request the mail job serves, with the site's name for the mail. A job whose request was replaced finds no row.
-- code_hash is set when an earlier attempt drew a code whose mail may not have gone out; a code used, expired or failed
-- five times since needs no mail, because no code drawn for it could be accepted.
SELECT c.email, c.language, c.email_hash, c.code_hash, c.previous_code_hash,
    (c.expires_at > clock_timestamp() AND c.used_at IS NULL AND c.failures < 5)::boolean AS pending, s.name
FROM accounts.registration_email_codes c JOIN accounts.sites s ON s.id = c.site_id
WHERE c.id = @id FOR UPDATE OF c;

-- name: IssueEmailCode :exec
-- The drawn code's hash, committed before its mail is sent, so every code a mail carries was valid when it went out. The
-- address stays until the mail is sent: a failed send's retry needs it.
UPDATE accounts.registration_email_codes SET code_hash = @code_hash WHERE id = @id;

-- name: EmailCodeSent :exec
-- The mail went out: the row keeps the code's hash and no longer names the address. A request replaced since keeps its own.
UPDATE accounts.registration_email_codes SET email = NULL, previous_code_hash = NULL
WHERE id = @id AND code_hash = @code_hash;

-- name: ForgetEmailCodeRequest :exec
-- A request whose mail cannot be sent for good, or that expired before it was: the address is not kept.
UPDATE accounts.registration_email_codes SET email = NULL WHERE id = @id;

-- name: LockEmailCode :many
-- The address's code as the check of a typed code sees it, locked so two checks count their failures in turn. A code
-- not yet mailed, used, expired or failed five times is not usable.
SELECT code_hash, failures,
    (code_hash IS NOT NULL AND used_at IS NULL AND expires_at > clock_timestamp() AND failures < 5)::boolean AS usable
FROM accounts.registration_email_codes WHERE site_id = @site_id AND email_hash = @email_hash FOR UPDATE;

-- name: CountEmailCodeFailure :one
UPDATE accounts.registration_email_codes SET failures = failures + 1
WHERE site_id = @site_id AND email_hash = @email_hash RETURNING failures;

-- name: SpendEmailCode :execrows
-- The registration's transaction spends the code it checked, keeping the row so the next code still waits for the
-- minute: none marked is a code replaced, used, failed out or expired since.
UPDATE accounts.registration_email_codes SET used_at = clock_timestamp()
WHERE site_id = @site_id AND email_hash = @email_hash AND code_hash = @code_hash AND used_at IS NULL
    AND expires_at > clock_timestamp() AND failures < 5;

-- name: PurgeEmailCodes :exec
-- The outer condition is checked again: a request renewed between the two reads is not expired.
DELETE FROM accounts.registration_email_codes WHERE (site_id, email_hash) IN (
    SELECT site_id, email_hash FROM accounts.registration_email_codes
    WHERE expires_at <= clock_timestamp() ORDER BY expires_at LIMIT 1000
) AND expires_at <= clock_timestamp();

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
