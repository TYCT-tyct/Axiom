package accounts

import (
	"context"
	"errors"
	"fmt"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// ErrAccountDeactivated is a user, or an admin switch on them, after the user deactivated their account. Only a user who
// proved a credential is told; the deactivation cannot be undone (docs/domains/accounts.md「停用与注销」).
var ErrAccountDeactivated = errors.New("accounts: the account was deactivated")

// ErrDeactivationConfirm is a deactivation whose typed confirmation is not the user's email address.
var ErrDeactivationConfirm = errors.New("accounts: the typed confirmation is not the account's email address")

// DeactivationBlocked is a deactivation something else still depends on. Reason is one of the Blocker values.
type DeactivationBlocked struct{ Reason Blocker }

func (e *DeactivationBlocked) Error() string {
	return "accounts: deactivation blocked: " + string(e.Reason)
}

// Blocker is what keeps an account from being deactivated now. The ones accounts owns are here; billing and payments
// name theirs through the CloseFunds hook.
type Blocker string

// The blockers accounts finds: a site of the account that is not disabled, and an organization account the user belongs
// to, whose ownership transfer comes later.
const (
	BlockerOwnsSite Blocker = "owns_site"
	BlockerTeam     Blocker = "team"
)

// Deactivation is what the user sends: the typed confirmation (their email address), the current password, and a
// current TOTP or recovery code when TOTP is on.
type Deactivation struct {
	Confirm, Password, Code string
}

// AccountTx is the part of a deactivation the modules above accounts do, in a transaction of the user's personal
// account. In Deactivate it runs under the user's lock, after accounts checked its own blockers and before it disables
// anything: they forfeit the money and remove what they hold, and an error rolls the whole deactivation back. In
// DeactivationBlockers it reads what they would refuse.
type AccountTx func(ctx context.Context, tx pg.Tx, site, account uuid.UUID) error

// DeactivationBlockers lists what keeps p's account from being deactivated, from accounts' side, and runs read in the
// same read-only transaction.
func (s *Service) DeactivationBlockers(ctx context.Context, p Principal, read AccountTx) ([]Blocker, error) {
	if p.user == (UserID{}) || p.Pending() || p.surface != Console {
		return nil, ErrNoSession
	}
	var blockers []Blocker
	err := s.db.ReadTx(ctx, pg.AccountScope(uuid.UUID(p.account)), func(tx pg.Tx) (err error) {
		if blockers, err = deactivationBlockers(ctx, tx, uuid.UUID(p.user), uuid.UUID(p.account)); err != nil {
			return err
		}
		return read(ctx, tx, uuid.UUID(p.site), uuid.UUID(p.account))
	})
	return blockers, err
}

// deactivationBlockers reads the sites the account operates and the organization accounts the user belongs to. The
// personal account's scope sees neither, a sub-site being the site's rows and a membership the organization's, so it asks
// accounts.deactivation_blockers, which answers in tx: a deactivation holding the user's lock never waits for a second
// connection.
func deactivationBlockers(ctx context.Context, tx pg.Tx, user, account uuid.UUID) ([]Blocker, error) {
	var site, team bool
	if err := tx.QueryRow(ctx, `SELECT owns_site, team FROM accounts.deactivation_blockers($1, $2)`, user, account).
		Scan(&site, &team); err != nil {
		return nil, fmt.Errorf("read what the account still holds: %w", err)
	}
	blockers := []Blocker{}
	if site {
		blockers = append(blockers, BlockerOwnsSite)
	}
	if team {
		blockers = append(blockers, BlockerTeam)
	}
	return blockers, nil
}

// Deactivate closes p's personal account for good, once p proves the password, a TOTP or recovery code when TOTP is on
// (or a session that passed a passkey when that is the second factor), and types the account's email. In one
// transaction under the user's lock: closeFunds forfeits the money; then the user and the account are disabled and
// marked deactivated, every session and platform grant ends, every key (call and management) is disabled, and the audit
// entry is written.
// The platform's last active administrator is ErrLastAdmin, before anything changes.
// A second call finds the user deactivated and answers ErrAccountDeactivated, changing nothing. A wrong password or
// code spends one of the user's failures.
func (s *Service) Deactivate(ctx context.Context, p Principal, d Deactivation, closeFunds AccountTx) (err error) {
	if p.user == (UserID{}) || p.Pending() || p.surface != Console {
		return ErrNoSession
	}
	if err := s.checkConfirmation(ctx, p, d.Confirm); err != nil {
		return err
	}
	if err := s.checkPasswordForChange(ctx, p, d.Password); err != nil {
		return err
	}
	defer func() { s.failed(ctx, p.securityAttempt(), "security.factor_failed", &err) }()
	l := s.snapshot.Load().sites[p.site].limits
	var refused error
	err = failing(s, ctx, s.userLimit(p.site, uuid.UUID(p.user), l), func() error {
		refused = s.db.Tx(ctx, pg.AccountScope(uuid.UUID(p.account)), func(tx pg.Tx) error {
			return s.deactivate(ctx, tx, p, d.Code, closeFunds)
		})
		if errors.Is(refused, ErrBadCode) {
			return refused // only a wrong code is a guess; the bucket is the user's, shared with sign-in's
		}
		return nil
	})
	if err == nil {
		err = refused
	}
	return err
}

// checkConfirmation compares the typed confirmation with the user's email, before any password is hashed.
func (s *Service) checkConfirmation(ctx context.Context, p Principal, confirm string) error {
	var email string
	if err := s.db.Tx(ctx, pg.AccountScope(uuid.UUID(p.account)), func(tx pg.Tx) (err error) {
		email, err = s.queries.PasswordRecipient(ctx, tx, uuid.UUID(p.user))
		return err
	}); err != nil {
		return fmt.Errorf("read the account's email: %w", err)
	}
	if normalEmail(confirm) != email {
		return ErrDeactivationConfirm
	}
	return nil
}

func (s *Service) deactivate(ctx context.Context, tx pg.Tx, p Principal, code string, closeFunds AccountTx) error {
	user, account := uuid.UUID(p.user), uuid.UUID(p.account)
	locked, err := s.lockUser(ctx, tx, user, p.factorVersion)
	if err != nil {
		return err
	}
	if err := s.proveSecondFactor(ctx, tx, p, locked, code); err != nil {
		return err
	}
	blockers, err := deactivationBlockers(ctx, tx, user, account)
	if err != nil {
		return err
	}
	if len(blockers) > 0 {
		return &DeactivationBlocked{Reason: blockers[0]}
	}
	// Deactivating ends the user's platform grants and sign-in, so the last active administrator may not; asked before
	// the money is touched, under the lock the admin's removals take after the user's row, as here.
	if err := keepAnAdmin(ctx, tx, user); err != nil {
		return err
	}
	if err := closeFunds(ctx, tx, locked.SiteID, account); err != nil {
		return err
	}
	var keys int64
	if err := tx.QueryRow(ctx, `WITH u AS (
            UPDATE accounts.users SET status = 'disabled', deactivated_at = now() WHERE id = $1),
        a AS (UPDATE accounts.accounts SET status = 'disabled', deactivated_at = now() WHERE id = $2),
        s AS (UPDATE accounts.sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL),
        g AS (UPDATE accounts.platform_grants SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL),
        k AS (UPDATE accounts.api_keys SET status = 'disabled', updated_at = now()
            WHERE account_id = $2 AND status = 'active' AND deleted_at IS NULL RETURNING 1)
        SELECT count(*) FROM k`, user, account).Scan(&keys); err != nil {
		return fmt.Errorf("deactivate the account: %w", err)
	}
	return audit.Record(ctx, tx, audit.Event{
		Actor: audit.User(user), Action: "account.deactivate", Target: userTarget(locked.SiteID, account, user),
		Detail: map[string]any{"keys_disabled": keys},
	})
}

// proveSecondFactor spends a TOTP or recovery code when TOTP is on; with a passkey as the only second factor the
// session itself must have passed it, since a passkey cannot be asked for again inside this request.
func (s *Service) proveSecondFactor(ctx context.Context, tx pg.Tx, p Principal, locked LockUserRow, code string) error {
	switch {
	case locked.Mfa:
		refused, err := s.spendCode(ctx, tx, uuid.UUID(p.user), locked, code)
		return errors.Join(err, refused)
	case locked.Passkeys && !p.Verified():
		return ErrMFARequired
	}
	return nil
}

// HoldUser keeps p's user from being deactivated until tx ends, and refuses one already deactivated. A write that gives
// the account something a deactivation must remove (a provider key) takes it first: a deactivation either waits for
// that write and then removes what it made, or commits first and the write is refused.
func (*Service) HoldUser(ctx context.Context, tx pg.Tx, p Principal) error {
	var deactivated bool
	if err := tx.QueryRow(ctx, `SELECT deactivated_at IS NOT NULL FROM accounts.users WHERE id = $1 FOR SHARE`,
		uuid.UUID(p.user)).Scan(&deactivated); err != nil {
		return fmt.Errorf("hold the user: %w", err)
	}
	if deactivated {
		return ErrAccountDeactivated
	}
	return nil
}
