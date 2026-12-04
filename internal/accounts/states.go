package accounts

import (
	"context"
	"errors"
	"fmt"
	"uuid"

	"axiom/internal/platform/alert"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// SetAccountSuspended pauses calls without preventing the owner from signing in. A deactivated account cannot be
// resumed: ErrAccountDeactivated.
func (*Service) SetAccountSuspended(ctx context.Context, tx pg.Tx, actor audit.Actor, id AccountID, suspended bool, reason string) error {
	var site uuid.UUID
	var before string
	var deactivated bool
	if err := tx.QueryRow(ctx, `SELECT site_id,status,deactivated_at IS NOT NULL FROM accounts.accounts WHERE id=$1 FOR NO KEY UPDATE`, uuid.UUID(id)).Scan(&site, &before, &deactivated); err != nil {
		if errors.Is(err, pg.ErrNoRows) {
			return ErrNotFound
		}
		return fmt.Errorf("lock account status: %w", err)
	}
	if deactivated && !suspended {
		return ErrAccountDeactivated
	}
	after := "active"
	if suspended {
		after = "disabled"
	}
	if before == after {
		return nil
	}
	if _, err := tx.Exec(ctx, `UPDATE accounts.accounts SET status=$2 WHERE id=$1`, uuid.UUID(id), after); err != nil {
		return fmt.Errorf("set account status: %w", err)
	}
	if err := audit.Record(ctx, tx, audit.Event{Actor: actor, Action: "account.status_change", Reason: reason, Target: audit.Target{Module: "accounts", Kind: "account", ID: id.TypeID(), Site: site, Account: uuid.UUID(id)}, Detail: map[string]any{"before": before, "after": after}}); err != nil {
		return err
	}
	sev := "info"
	if suspended {
		sev = "critical"
	}
	return alert.Persist(ctx, tx, uuid.NewV7(), alert.Signal{
		Kind: "accounts.account_suspended", Key: id.TypeID(), Severity: sev, Resolved: !suspended,
		Fields: map[string]string{"site": site.String()},
	})
}

// SetAccountTier moves an account to another tier of its site. The account row is locked, so two changes to one account
// queue; the same tier changes nothing and writes no audit entry, and a tier of another site or a disabled one is a
// *SettingError.
func (*Service) SetAccountTier(ctx context.Context, tx pg.Tx, actor audit.Actor, id AccountID, tier TierID, reason string) error {
	// Lock the account on its own before reading the tier names. Locking through a join can pair the account row a
	// waiter rechecks after another transaction commits with the tier row it read before waiting; the join then finds
	// no row and an account that exists looks missing.
	var site, beforeID uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT site_id,tier_id FROM accounts.accounts WHERE id=$1 FOR NO KEY UPDATE`,
		uuid.UUID(id)).Scan(&site, &beforeID); err != nil {
		if errors.Is(err, pg.ErrNoRows) {
			return ErrNotFound
		}
		return fmt.Errorf("lock account tier: %w", err)
	}
	if TierID(beforeID) == tier {
		return nil
	}
	var after string
	var disabled bool
	if err := tx.QueryRow(ctx, `SELECT name, disabled FROM accounts.tiers WHERE site_id=$1 AND id=$2`,
		site, uuid.UUID(tier)).Scan(&after, &disabled); err != nil {
		if errors.Is(err, pg.ErrNoRows) {
			return &SettingError{"tier_id", "must be one of the account's site's tiers"}
		}
		return fmt.Errorf("read the tier: %w", err)
	}
	if disabled {
		return &SettingError{"tier_id", "is disabled"}
	}
	var before string
	if err := tx.QueryRow(ctx, `SELECT name FROM accounts.tiers WHERE site_id=$1 AND id=$2`,
		site, beforeID).Scan(&before); err != nil {
		return fmt.Errorf("read the current tier: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE accounts.accounts SET tier_id=$2 WHERE id=$1`, uuid.UUID(id), uuid.UUID(tier)); err != nil {
		return fmt.Errorf("set account tier: %w", err)
	}
	return audit.Record(ctx, tx, audit.Event{Actor: actor, Action: "account.tier_change", Reason: reason, Target: audit.Target{Module: "accounts", Kind: "account", ID: id.TypeID(), Site: site, Account: uuid.UUID(id)}, Detail: map[string]any{"before": before, "after": after}})
}

var (
	// ErrSelfChange is an administrator changing their own sign-in or platform roles: another administrator does it, so
	// no one locks themselves out or grants themselves back what was taken.
	ErrSelfChange = errors.New("accounts: administrators cannot change their own sign-in or platform roles")
	// ErrLastAdmin is a change that would leave the platform without an active administrator, whom only the command
	// line could then bring back.
	ErrLastAdmin = errors.New("accounts: the platform would have no active administrator left")
)

// platformAdmin is the built-in role the platform always keeps at least one active holder of.
const platformAdmin = "admin"

// keepAnAdmin refuses with ErrLastAdmin a change that takes user out of the platform's active administrators (an
// unrevoked grant of the built-in admin role, and sign-in not disabled) when no other one is left. It first takes the
// lock every such change queues on, so two administrators removing each other at once cannot both still see the other:
// the second reads, in a statement after the lock, what the first committed.
func keepAnAdmin(ctx context.Context, tx pg.Tx, user uuid.UUID) error {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('accounts.platform_admins'))`); err != nil {
		return fmt.Errorf("queue the administrators' change: %w", err)
	}
	var admin, others bool
	if err := tx.QueryRow(ctx, `SELECT coalesce(bool_or(u.id = $1), false), coalesce(bool_or(u.id <> $1), false)
		FROM accounts.platform_grants g JOIN accounts.roles r ON r.id = g.role_id JOIN accounts.users u ON u.id = g.user_id
		WHERE r.name = $2 AND r.builtin AND g.revoked_at IS NULL AND u.status = 'active'`, user, platformAdmin).Scan(&admin, &others); err != nil {
		return fmt.Errorf("count the active administrators: %w", err)
	}
	if admin && !others {
		return ErrLastAdmin
	}
	return nil
}

// SetUserSignInDisabled revokes all sessions under the same user lock as session issuance.
// Restoring sign-in preserves factors and never restores a revoked session; a deactivated user's cannot be restored.
// An administrator's own sign-in is ErrSelfChange, and disabling the last active administrator ErrLastAdmin.
func (*Service) SetUserSignInDisabled(ctx context.Context, tx pg.Tx, actor audit.Actor, id UserID, disabled bool, reason string) error {
	if self, ok := actor.UserID(); ok && self == uuid.UUID(id) {
		return ErrSelfChange
	}
	var site, account uuid.UUID
	var before string
	var deactivated bool
	if err := tx.QueryRow(ctx, `SELECT site_id,account_id,status,deactivated_at IS NOT NULL FROM accounts.users WHERE id=$1 FOR UPDATE`, uuid.UUID(id)).Scan(&site, &account, &before, &deactivated); err != nil {
		if errors.Is(err, pg.ErrNoRows) {
			return ErrNotFound
		}
		return fmt.Errorf("lock user status: %w", err)
	}
	if deactivated && !disabled {
		return ErrAccountDeactivated
	}
	after := "active"
	if disabled {
		after = "disabled"
	}
	if before == after {
		return nil
	}
	if err := writeSignIn(ctx, tx, uuid.UUID(id), after); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Event{Actor: actor, Action: "user.sign_in_change", Reason: reason, Target: userTarget(site, account, uuid.UUID(id)), Detail: map[string]any{"before": before, "after": after}})
}

// writeSignIn stores a changed sign-in state of the locked user. Disabling first keeps an administrator, counting the
// user while still active, and afterwards ends the user's sessions.
func writeSignIn(ctx context.Context, tx pg.Tx, user uuid.UUID, after string) error {
	disabled := after == "disabled"
	if disabled {
		if err := keepAnAdmin(ctx, tx, user); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE accounts.users SET status=$2 WHERE id=$1`, user, after); err != nil {
		return fmt.Errorf("set user status: %w", err)
	}
	if !disabled {
		return nil
	}
	if _, err := tx.Exec(ctx, `UPDATE accounts.sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`, user); err != nil {
		return fmt.Errorf("revoke disabled user's sessions: %w", err)
	}
	return nil
}

// PlatformGrant is the most recent grant of a role, including its revocation state.
type PlatformGrant struct {
	Role    string `json:"role"`
	Revoked bool   `json:"revoked"`
}

// UserPlatformGrants reads the latest grant of each role; an unknown user is ErrNotFound.
func (*Service) UserPlatformGrants(ctx context.Context, tx pg.Tx, id UserID) ([]PlatformGrant, error) {
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM accounts.users WHERE id=$1)`, uuid.UUID(id)).Scan(&exists); err != nil {
		return nil, err
	}
	if !exists {
		return nil, ErrNotFound
	}
	rows, err := tx.Query(ctx, `SELECT DISTINCT ON(r.name) r.name,g.revoked_at IS NOT NULL FROM accounts.platform_grants g JOIN accounts.roles r ON r.id=g.role_id WHERE g.user_id=$1 ORDER BY r.name,(g.revoked_at IS NULL) DESC,g.id DESC`, uuid.UUID(id))
	if err != nil {
		return nil, fmt.Errorf("read platform grants: %w", err)
	}
	defer rows.Close()
	grants := []PlatformGrant{}
	for rows.Next() {
		var g PlatformGrant
		if err := rows.Scan(&g.Role, &g.Revoked); err != nil {
			return nil, err
		}
		grants = append(grants, g)
	}
	return grants, rows.Err()
}

// SetPlatformGrantRevoked revokes a held grant, or restores a historical one by inserting
// a new row. Restoration cannot grant permissions that the operator does not hold. The operator's own grants are
// ErrSelfChange, and revoking the last active administrator's admin role ErrLastAdmin.
func (*Service) SetPlatformGrantRevoked(ctx context.Context, tx pg.Tx, p Principal, id UserID, role string, revoked bool, reason string) error {
	if p.user == id {
		return ErrSelfChange
	}
	var site, account uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT site_id,account_id FROM accounts.users WHERE id=$1 FOR UPDATE`, uuid.UUID(id)).Scan(&site, &account); err != nil {
		if errors.Is(err, pg.ErrNoRows) {
			return ErrNotFound
		}
		return fmt.Errorf("lock grant user: %w", err)
	}
	var grant, roleID uuid.UUID
	var before bool
	if err := tx.QueryRow(ctx, `SELECT g.id,g.role_id,g.revoked_at IS NOT NULL FROM accounts.platform_grants g JOIN accounts.roles r ON r.id=g.role_id WHERE g.user_id=$1 AND r.name=$2 ORDER BY (g.revoked_at IS NULL) DESC,g.id DESC LIMIT 1`, uuid.UUID(id), role).Scan(&grant, &roleID, &before); err != nil {
		if errors.Is(err, pg.ErrNoRows) {
			return ErrNotFound
		}
		return fmt.Errorf("read grant: %w", err)
	}
	if before == revoked {
		return nil
	}
	if revoked {
		if err := revokePlatformGrant(ctx, tx, uuid.UUID(id), grant, role); err != nil {
			return err
		}
	} else if restored, err := restorePlatformGrant(ctx, tx, p, id, roleID, site, account); err != nil || !restored {
		return err
	}
	return audit.Record(ctx, tx, audit.Event{Actor: audit.User(uuid.UUID(p.user)), Action: "platform_grant.status_change", Reason: reason, Target: userTarget(site, account, uuid.UUID(id)), Detail: map[string]any{"role": role, "before_revoked": before, "after_revoked": revoked}})
}

// revokePlatformGrant ends the held grant of role to the locked user; the admin role's keeps an administrator first.
func revokePlatformGrant(ctx context.Context, tx pg.Tx, user, grant uuid.UUID, role string) error {
	if role == platformAdmin {
		if err := keepAnAdmin(ctx, tx, user); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE accounts.platform_grants SET revoked_at=now() WHERE id=$1`, grant); err != nil {
		return fmt.Errorf("revoke platform grant: %w", err)
	}
	return nil
}

// restorePlatformGrant inserts a new row for a revoked grant. It reports false when a concurrent restore already did.
func restorePlatformGrant(ctx context.Context, tx pg.Tx, p Principal, id UserID, roleID, site, account uuid.UUID) (bool, error) {
	var subset bool
	if err := tx.QueryRow(ctx, `SELECT (r.permissions || r.additional_permissions) <@ ARRAY(
            SELECT DISTINCT unnest(held.permissions || held.additional_permissions)
            FROM accounts.platform_grants g JOIN accounts.roles held ON held.id=g.role_id
            WHERE g.user_id=$1 AND g.revoked_at IS NULL)
            FROM accounts.roles r WHERE r.id=$2`, uuid.UUID(p.user), roleID).Scan(&subset); err != nil {
		return false, fmt.Errorf("check restored grant permissions: %w", err)
	}
	if !subset {
		return false, ErrForbidden
	}
	inserted, err := tx.Exec(ctx, `INSERT INTO accounts.platform_grants(id,site_id,account_id,user_id,role_id,granted_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,role_id) WHERE revoked_at IS NULL DO NOTHING`, uuid.NewV7(), site, account, uuid.UUID(id), roleID, uuid.UUID(p.user))
	if err != nil {
		return false, fmt.Errorf("restore platform grant: %w", err)
	}
	return inserted.RowsAffected() > 0, nil
}
