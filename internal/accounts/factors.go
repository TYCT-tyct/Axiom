package accounts

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"strings"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/secret"
)

var (
	// ErrBadCode is a TOTP or recovery code refused.
	ErrBadCode = errors.New("accounts: wrong code")
	// ErrCodeReused is a TOTP code of a step already spent, or older than one: right, but a code counts once, so the
	// person waits for the authenticator's next one. It is an ErrBadCode, so it spends an attempt as a wrong code does.
	ErrCodeReused = fmt.Errorf("%w: the code was already used; wait for the next one", ErrBadCode)
	// ErrMFAExhausted is a pending sign-in that has spent the attempts its session allows, by codes or passkeys. Waiting
	// does not restore them, and no code is checked any more: the person must sign in again.
	ErrMFAExhausted = errors.New("accounts: the pending sign-in's attempts are used up, sign in again")
	// ErrBadSecret is a TOTP secret that is not 20 bytes of base32.
	ErrBadSecret = errors.New("accounts: not a TOTP secret")
	// ErrTOTPOn is turning on two-step verification for a user who has it; ReplaceTOTP is how it is replaced instead.
	ErrTOTPOn = errors.New("accounts: two-step verification is already on")
	// ErrTOTPOff is replacing two-step verification for a user who does not have it.
	ErrTOTPOff = errors.New("accounts: two-step verification is not on")
)

const recoveryCodeCount = 10 // each 80 random bits

// VerifyMFA turns the request's pending session into a two-step-verified one when code is the user's current TOTP
// code or an unused recovery code. It spends one of the IP's attempts and, until it succeeds, one of the user's code
// failures, across challenges (ErrTooManyAttempts when none is left). Under the user's lock it checks the pending session (not revoked or expired, its
// factor version the user's, attempts left) and spends the code with a conditional update that must change one row;
// a wrong code only counts an attempt, which commits. The pending session is revoked and a new one with new tokens
// issued, so one challenge yields one session.
func (s *Service) VerifyMFA(ctx context.Context, r *http.Request, code string, ip netip.Addr, userAgent string) (out Issued, err error) {
	d0, _, domainErr := s.domain(r.Host)
	if domainErr != nil {
		return Issued{}, domainErr
	}
	event := securityAttempt{site: d0.site, surface: d0.surface}
	defer func() { s.failed(ctx, event, "security.mfa_failed", &err) }()
	found, tokenHash, d, err := s.sessionOf(ctx, r)
	if err != nil {
		return Issued{}, err
	}
	event.user, event.account, event.session = found.UserID, found.AccountID, found.SessionID
	if err := s.fromIP(ctx, d.site, ip); err != nil {
		return Issued{}, err
	}
	l := s.snapshot.Load().sites[d.site].limits
	var issued Issued
	err = failing(s, ctx, s.userLimit(d.site, found.UserID, l), func() error {
		issued, err = s.verifyMFA(ctx, r, code, found, tokenHash, d, l.challengeAttempts, ip, userAgent)
		return err
	})
	return issued, err
}

func (s *Service) verifyMFA(ctx context.Context, r *http.Request, code string, found SessionTenantRow, tokenHash []byte, d domain, attempts int, ip netip.Addr, userAgent string) (Issued, error) {
	var issued Issued
	var refused error
	err := s.db.Tx(ctx, pg.AccountScope(found.AccountID), func(tx pg.Tx) error {
		pending, locked, err := s.lockPendingAttempt(ctx, tx, found.UserID, tokenHash, attempts)
		if err != nil {
			return err
		}
		if err := checkCSRF(r, d, pending.CsrfToken); err != nil {
			return err
		}
		if refused, err = s.spendCode(ctx, tx, found.UserID, locked, code); err != nil || refused != nil {
			return errors.Join(err, s.queries.CountMFAAttempt(ctx, tx, pending.ID))
		}
		if revoked, err := s.queries.RevokeSession(ctx, tx, pending.ID); err != nil || revoked != 1 {
			return errors.Join(err, ErrNoSession)
		}
		issued, err = s.issue(ctx, tx, newSession{
			user: found.UserID, account: found.AccountID, site: s.snapshot.Load().sites[d.site], surface: d.surface,
			level: levelMFA, factorVersion: locked.FactorVersion, ip: ip, userAgent: userAgent,
		})
		if err != nil {
			return err
		}
		return (securityAttempt{site: d.site, user: found.UserID, account: found.AccountID, session: issued.session, surface: d.surface}).record(ctx, tx, "security.mfa")
	})
	if err == nil && refused != nil {
		return Issued{}, refused
	}
	return issued, err
}

// lockPending locks the user first, then reads the pending session with tokenHash: it must be unrevoked, unexpired and
// of the user's current factor version.
func (s *Service) lockPending(ctx context.Context, tx pg.Tx, user uuid.UUID, tokenHash []byte) (PendingSessionRow, LockUserRow, error) {
	users, err := s.queries.LockUser(ctx, tx, user)
	if err != nil {
		return PendingSessionRow{}, LockUserRow{}, err
	}
	pending, err := s.queries.PendingSession(ctx, tx, tokenHash)
	if err != nil {
		return PendingSessionRow{}, LockUserRow{}, err
	}
	return lockedPending(users, pending)
}

// lockPendingAttempt is lockPending with the per-challenge attempt budget: a path that spends an attempt on a failure
// refuses once the budget is used up, as the end of the sign-in rather than a wrong code, since not even a right one
// would pass.
func (s *Service) lockPendingAttempt(ctx context.Context, tx pg.Tx, user uuid.UUID, tokenHash []byte, attempts int) (PendingSessionRow, LockUserRow, error) {
	pending, locked, err := s.lockPending(ctx, tx, user, tokenHash)
	if err != nil {
		return PendingSessionRow{}, LockUserRow{}, err
	}
	if int(pending.MfaAttempts) >= attempts {
		return PendingSessionRow{}, LockUserRow{}, ErrMFAExhausted
	}
	return pending, locked, nil
}

// lockPendingID is lockPending for a session the caller already authenticated: the principal's session ID replaces the
// token hash, so a passkey ceremony does not read the cookie a second time.
func (s *Service) lockPendingID(ctx context.Context, tx pg.Tx, user, session uuid.UUID) (PendingSessionRow, LockUserRow, error) {
	users, err := s.queries.LockUser(ctx, tx, user)
	if err != nil {
		return PendingSessionRow{}, LockUserRow{}, err
	}
	rows, err := s.queries.PendingSessionByID(ctx, tx, PendingSessionByIDParams{ID: session, UserID: user})
	if err != nil {
		return PendingSessionRow{}, LockUserRow{}, err
	}
	pending := make([]PendingSessionRow, len(rows))
	for i := range rows {
		pending[i] = PendingSessionRow(rows[i])
	}
	return lockedPending(users, pending)
}

// lockedPending is the check both pending-session lookups end with: an active user and a live pending session at the
// user's current factor version.
func lockedPending(users []LockUserRow, pending []PendingSessionRow) (PendingSessionRow, LockUserRow, error) {
	if len(users) == 0 || !users[0].Active || len(pending) == 0 || pending[0].FactorVersion != users[0].FactorVersion {
		return PendingSessionRow{}, LockUserRow{}, ErrNoSession
	}
	return pending[0], users[0], nil
}

// spendCode spends code as the user's TOTP code of a step not used yet, or as an unused recovery code of the current
// factor version; each update must change exactly one row. refused is nil when the code was spent, ErrCodeReused for
// the code of a step already spent, and ErrBadCode for any other code; err is a failure of the database.
func (s *Service) spendCode(ctx context.Context, tx pg.Tx, user uuid.UUID, locked LockUserRow, code string) (refused, err error) {
	if totp, err := s.openTOTP(user, locked); err == nil {
		if step, ok := totpStep(totp, code, s.now()); ok {
			return s.advanceTOTP(ctx, tx, user, step)
		}
	} else if !errors.Is(err, errNoTOTP) {
		return nil, err
	}
	hash := recoveryHash(code)
	changed, err := s.queries.UseRecoveryCode(ctx, tx, UseRecoveryCodeParams{
		UserID: user, CodeHash: hash[:], FactorVersion: locked.FactorVersion,
	})
	if err != nil || changed == 1 {
		return nil, err
	}
	return ErrBadCode, nil
}

// advanceTOTP spends a matching code's step: one at or before the last step spent is a code already used.
func (s *Service) advanceTOTP(ctx context.Context, tx pg.Tx, user uuid.UUID, step int64) (refused, err error) {
	changed, err := s.queries.AdvanceTOTP(ctx, tx, AdvanceTOTPParams{Step: step, ID: user})
	if err != nil || changed == 1 {
		return nil, err
	}
	return ErrCodeReused, nil
}

var errNoTOTP = errors.New("accounts: no TOTP secret")

// openTOTP decrypts the user's TOTP secret, sealed to its row and purpose.
func (s *Service) openTOTP(user uuid.UUID, locked LockUserRow) ([]byte, error) {
	if locked.TotpKeyVersion == nil {
		return nil, errNoTOTP
	}
	opened, err := s.keyring.Open(secret.Sealed{
		Ciphertext: locked.TotpCiphertext, Nonce: locked.TotpNonce, WrappedDEK: locked.TotpWrappedDek,
		KeyVersion: uint32(*locked.TotpKeyVersion), // #nosec G115 -- the column holds a uint32
	}, totpLocation(user))
	if err != nil {
		return nil, fmt.Errorf("open the TOTP secret: %w", err)
	}
	return totpBase32.DecodeString(opened.Reveal())
}

func totpLocation(user uuid.UUID) secret.Location {
	return secret.Location{Table: "accounts.users", RowID: user.String(), Purpose: "totp"}
}

// BeginTOTP is a new TOTP secret for p to add to an authenticator app, as base32 and as the app's URI. Nothing is
// stored until ConfirmTOTP.
func (*Service) BeginTOTP(p Principal) (secretText, uri string) {
	key := newTOTPSecret()
	return totpBase32.EncodeToString(key), totpURI(key, p.user.TypeID())
}

// FactorChange is a change to a user's factors: a new TOTP secret confirmed with the password and one of its codes,
// new recovery codes confirmed with a current TOTP code, or a replacement TOTP secret confirmed with a current TOTP
// or recovery code (CurrentCode) and a code from the new secret (Code).
type FactorChange struct {
	Secret, Password, Code, CurrentCode string
	ClientIP                            netip.Addr
	UserAgent                           string
}

// ConfirmTOTP turns on two-step verification for p with the secret BeginTOTP gave, when password is the user's and
// code is the secret's, and the user has none yet: under the user's lock, one already on is ErrTOTPOn and changes
// nothing. The factor version goes up, so every other session and recovery code stops working; the new recovery codes
// and a two-step-verified session for this device are returned. A wrong code or password spends one of the user's
// code failures, as in VerifyMFA.
func (s *Service) ConfirmTOTP(ctx context.Context, p Principal, c FactorChange) (out Issued, recovery []string, err error) {
	defer func() { s.failed(ctx, p.securityAttempt(), "security.factor_failed", &err) }()
	l := s.snapshot.Load().sites[p.site].limits
	var issued Issued
	var codes []string
	var refused error
	err = failing(s, ctx, s.userLimit(p.site, uuid.UUID(p.user), l), func() error {
		issued, codes, refused = s.confirmTOTP(ctx, p, c)
		if errors.Is(refused, ErrBadCode) || errors.Is(refused, ErrBadCredentials) {
			return refused // a wrong guess is the only thing that counts; the bucket is the user's, shared with sign-in's
		}
		return nil
	})
	if err == nil {
		err = refused
	}
	return issued, codes, err
}

func (s *Service) confirmTOTP(ctx context.Context, p Principal, c FactorChange) (Issued, []string, error) {
	key, err := totpBase32.DecodeString(strings.ToUpper(c.Secret))
	if err != nil || len(key) != 20 {
		return Issued{}, nil, ErrBadSecret
	}
	step, ok := totpStep(key, c.Code, s.now())
	if !ok {
		return Issued{}, nil, ErrBadCode
	}
	if err := s.checkPassword(ctx, p, c.Password); err != nil {
		return Issued{}, nil, err
	}
	user := uuid.UUID(p.user)
	sealed := s.keyring.Seal(secret.New(totpBase32.EncodeToString(key)), totpLocation(user))
	version := int64(sealed.KeyVersion)
	return s.changeFactors(ctx, p, c, "user.totp_enable", func(tx pg.Tx, locked LockUserRow) error {
		if locked.Mfa {
			return ErrTOTPOn
		}
		// A passkey is already a second factor: adding TOTP must not be a way to replace it with a factor the
		// admin listener can set up from a password session, so this ceremony needs the passkey proved first.
		if locked.Passkeys {
			if !p.Verified() {
				return ErrMFARequired
			}
			// The database trigger is the same boundary an older node cannot bypass: only this transaction, after the
			// passkey check above, may mark the enrollment as having proved the passkey.
			if err := tx.MarkPasskeyProved(ctx, user); err != nil {
				return err
			}
		}
		return s.queries.EnableTOTP(ctx, tx, EnableTOTPParams{
			Ciphertext: sealed.Ciphertext, Nonce: sealed.Nonce, WrappedDek: sealed.WrappedDEK, KeyVersion: &version,
			Step: step, ID: user,
		})
	})
}

// ReplaceTOTP replaces two-step verification's TOTP secret for p when CurrentCode is a current TOTP code or an unused
// recovery code and Code is a code from the new secret. It is for a user who has the factor on and is signed in on the
// console or the admin; both APIs ask for a session that passed two-step verification, and the current code is the
// proof this method checks; a factor that is off is ErrTOTPOff. The current code is
// spent and the factor version rises under the user's lock, so every other session, on either surface, and every
// recovery code ends; the new recovery codes and a two-step-verified session of p's surface for this device are
// returned. A wrong current or new code spends one of the user's code failures, as in VerifyMFA.
func (s *Service) ReplaceTOTP(ctx context.Context, p Principal, c FactorChange) (out Issued, recovery []string, err error) {
	if p.user == (UserID{}) || p.Pending() {
		return Issued{}, nil, ErrNoSession
	}
	defer func() { s.failed(ctx, p.securityAttempt(), "security.factor_failed", &err) }()
	l := s.snapshot.Load().sites[p.site].limits
	var issued Issued
	var codes []string
	var refused error
	err = failing(s, ctx, s.userLimit(p.site, uuid.UUID(p.user), l), func() error {
		issued, codes, refused = s.replaceTOTP(ctx, p, c)
		if errors.Is(refused, ErrBadCode) {
			return refused // a wrong guess is the only thing that counts; the bucket is the user's, shared with sign-in's
		}
		return nil
	})
	if err == nil {
		err = refused
	}
	return issued, codes, err
}

func (s *Service) replaceTOTP(ctx context.Context, p Principal, c FactorChange) (Issued, []string, error) {
	key, err := totpBase32.DecodeString(strings.ToUpper(c.Secret))
	if err != nil || len(key) != 20 {
		return Issued{}, nil, ErrBadSecret
	}
	step, ok := totpStep(key, c.Code, s.now())
	if !ok {
		return Issued{}, nil, ErrBadCode
	}
	user := uuid.UUID(p.user)
	sealed := s.keyring.Seal(secret.New(totpBase32.EncodeToString(key)), totpLocation(user))
	version := int64(sealed.KeyVersion)
	return s.changeFactors(ctx, p, c, "user.totp_replace", func(tx pg.Tx, locked LockUserRow) error {
		if !locked.Mfa {
			return ErrTOTPOff
		}
		refused, err := s.spendCode(ctx, tx, user, locked, c.CurrentCode)
		if err != nil {
			return err
		}
		if refused != nil {
			return refused
		}
		return s.queries.ReplaceTOTP(ctx, tx, ReplaceTOTPParams{
			Ciphertext: sealed.Ciphertext, Nonce: sealed.Nonce, WrappedDek: sealed.WrappedDEK, KeyVersion: &version,
			Step: step, ID: user,
		})
	})
}

// RegenerateRecoveryCodes replaces p's recovery codes when code is a current TOTP code, raising the factor version
// as ConfirmTOTP does. A wrong code counts among the user's code failures, as in VerifyMFA.
func (s *Service) RegenerateRecoveryCodes(ctx context.Context, p Principal, c FactorChange) (issued Issued, codes []string, err error) {
	defer func() { s.failed(ctx, p.securityAttempt(), "security.factor_failed", &err) }()
	l := s.snapshot.Load().sites[p.site].limits
	err = failing(s, ctx, s.userLimit(p.site, uuid.UUID(p.user), l), func() error {
		issued, codes, err = s.regenerateRecoveryCodes(ctx, p, c)
		return err
	})
	return issued, codes, err
}

func (s *Service) regenerateRecoveryCodes(ctx context.Context, p Principal, c FactorChange) (Issued, []string, error) {
	user := uuid.UUID(p.user)
	return s.changeFactors(ctx, p, c, "user.recovery_codes_regenerate", func(tx pg.Tx, locked LockUserRow) error {
		key, err := s.openTOTP(user, locked)
		if err != nil {
			return errors.Join(err, ErrBadCode)
		}
		step, ok := totpStep(key, c.Code, s.now())
		if !ok {
			return ErrBadCode
		}
		refused, err := s.advanceTOTP(ctx, tx, user, step)
		return errors.Join(err, refused)
	})
}

// changeFactors locks p's user, refuses factors changed since p's session, runs change and finishes the change with
// a two-step-verified session and new recovery codes, all in one transaction. It records action in the audit log in the
// same transaction: no change without its entry, and the entry names the user, never a secret or a code.
func (s *Service) changeFactors(ctx context.Context, p Principal, c FactorChange, action string, change func(pg.Tx, LockUserRow) error) (Issued, []string, error) {
	user, account := uuid.UUID(p.user), uuid.UUID(p.account)
	var codes []string
	var issued Issued
	err := s.db.Tx(ctx, pg.AccountScope(account), func(tx pg.Tx) error {
		locked, err := s.lockUser(ctx, tx, user, p.factorVersion)
		if err != nil {
			return err
		}
		if err := change(tx, locked); err != nil {
			return err
		}
		// Every caller of changeFactors made two-step verification on: enabling makes it on, and replacing or
		// regenerating needs it already on.
		if issued, codes, err = s.finishFactorChange(ctx, tx, locked, factorFinish{
			session: newSession{
				user: user, account: account, site: s.snapshot.Load().sites[p.site], surface: p.surface,
				level: levelMFA, ip: c.ClientIP, userAgent: c.UserAgent,
			},
			totpOn: true,
		}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Event{Actor: audit.User(user), Action: action, Target: audit.Target{
			Module: "accounts", Kind: "user", ID: p.user.TypeID(), Site: locked.SiteID, Account: account,
		}})
	})
	if err != nil {
		return Issued{}, nil, err
	}
	return issued, codes, nil
}

// factorFinish is how a factor change ends.
type factorFinish struct {
	// session is the replacement session to issue; its factor version is the one the change made.
	session newSession
	// totpOn says the user has TOTP after the change, so new recovery codes are made. It is not locked.Mfa: enabling
	// TOTP turns it on in this change.
	totpOn bool
	// sealOnSession keeps the codes on the new session, encrypted under its token, for the console to read once: a
	// provider link answers with a redirect and cannot carry them. Unread codes die with the session.
	sealOnSession bool
}

// finishFactorChange ends a factor change under the user's lock: it raises the factor version, makes new recovery
// codes when TOTP is on, and issues the replacement session with the new version. The version bump stops every other
// session and every old recovery code, so the codes returned here are the only ones that work. Every path that ends
// such a change goes through this function — TOTP enable, replace and regenerate, password change, email confirmation, provider link and
// unlink, passkey add and remove — so none can leave the user with codes the bump stopped and no replacements.
func (s *Service) finishFactorChange(ctx context.Context, tx pg.Tx, locked LockUserRow, f factorFinish) (Issued, []string, error) {
	if err := s.queries.BumpFactorVersion(ctx, tx, f.session.user); err != nil {
		return Issued{}, nil, err
	}
	f.session.factorVersion = locked.FactorVersion + 1
	var codes []string
	var err error
	if f.totpOn {
		codes, err = s.insertRecoveryCodes(ctx, tx, f.session.user, f.session.account, uuid.UUID(f.session.site.ID), f.session.factorVersion)
		if err != nil {
			return Issued{}, nil, err
		}
	}
	issued, err := s.issue(ctx, tx, f.session)
	if err != nil {
		return Issued{}, nil, err
	}
	if f.sealOnSession && len(codes) > 0 {
		ciphertext, nonce, err := sealRecoveryCodes(issued.Token, issued.session, codes)
		if err != nil {
			return Issued{}, nil, err
		}
		if err := s.queries.SetSessionRecoveryCodes(ctx, tx, SetSessionRecoveryCodesParams{
			ID: issued.session, Ciphertext: ciphertext, Nonce: nonce,
		}); err != nil {
			return Issued{}, nil, err
		}
	}
	return issued, codes, nil
}

// recoveryCodesKey derives the key the codes a redirect cannot return are encrypted under, from the session token the
// browser holds: the row keeps ciphertext the database alone cannot open, and no key-ring key is referenced, so the
// codes are nothing to rewrap or retire. The associated data binds them to the session row.
func recoveryCodesKey(token string, session uuid.UUID) (cipher.AEAD, []byte, error) {
	mac := hmac.New(sha256.New, []byte(token))
	mac.Write([]byte("axiom/accounts/recovery-codes/v1"))
	block, err := aes.NewCipher(mac.Sum(nil))
	if err != nil {
		return nil, nil, fmt.Errorf("derive the recovery-code key: %w", err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, nil, fmt.Errorf("make the recovery-code cipher: %w", err)
	}
	return aead, []byte("accounts.sessions/" + session.String() + "/recovery_codes"), nil
}

func sealRecoveryCodes(token string, session uuid.UUID, codes []string) (ciphertext, nonce []byte, err error) {
	aead, aad, err := recoveryCodesKey(token, session)
	if err != nil {
		return nil, nil, err
	}
	nonce = make([]byte, aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, nil, fmt.Errorf("make a recovery-code nonce: %w", err)
	}
	return aead.Seal(nil, nonce, []byte(strings.Join(codes, "\n")), aad), nonce, nil
}

func openRecoveryCodes(token string, session uuid.UUID, ciphertext, nonce []byte) ([]string, error) {
	aead, aad, err := recoveryCodesKey(token, session)
	if err != nil {
		return nil, err
	}
	opened, err := aead.Open(nil, nonce, ciphertext, aad)
	if err != nil {
		return nil, fmt.Errorf("open the recovery codes left for the session: %w", err)
	}
	return strings.Split(string(opened), "\n"), nil
}

// TakePendingRecoveryCodes returns the new codes a link left on p's session and clears them in the same transaction,
// so only the first call gets them. None when the session has none, including when another call already took them.
// The request is what holds the session token the codes are encrypted under; a token that does not open them means
// the row is not this session's and is refused, not shown.
func (s *Service) TakePendingRecoveryCodes(ctx context.Context, r *http.Request, p Principal) ([]string, error) {
	if p.user == (UserID{}) || p.session == (SessionID{}) || p.Pending() {
		return nil, ErrNoSession
	}
	d, _, err := s.domain(r.Host)
	if err != nil {
		return nil, err
	}
	token, err := sessionToken(r, d)
	if err != nil {
		return nil, err
	}
	var codes []string
	err = s.db.Tx(ctx, pg.AccountScope(uuid.UUID(p.account)), func(tx pg.Tx) error {
		row, err := s.queries.LockSessionRecoveryCodes(ctx, tx, uuid.UUID(p.session))
		if errors.Is(err, pg.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if codes, err = openRecoveryCodes(token, uuid.UUID(p.session), row.RecoveryCodesCiphertext, row.RecoveryCodesNonce); err != nil {
			return err
		}
		return s.queries.ClearSessionRecoveryCodes(ctx, tx, uuid.UUID(p.session))
	})
	if err != nil {
		return nil, err
	}
	if codes == nil {
		codes = []string{}
	}
	return codes, nil
}

// checkPassword checks password against p's user's, outside any transaction that holds a lock.
func (s *Service) checkPassword(ctx context.Context, p Principal, password string) error {
	var stored []UserPasswordRow
	if err := s.db.Tx(ctx, pg.AccountScope(uuid.UUID(p.account)), func(tx pg.Tx) error {
		var err error
		stored, err = s.queries.UserPassword(ctx, tx, uuid.UUID(p.user))
		return err
	}); err != nil {
		return fmt.Errorf("check the password: %w", err)
	}
	if len(stored) == 0 {
		return ErrBadCredentials
	}
	matched := false
	if err := s.hash(ctx, func() { matched = passwordMatches(stored[0].PasswordHash, password) }); err != nil {
		return err
	}
	if !matched {
		return ErrBadCredentials
	}
	return nil
}

var recoveryAlphabet = base32.NewEncoding("abcdefghijklmnopqrstuvwxyz234567").WithPadding(base32.NoPadding)

// newRecoveryCode is 80 random bits as four groups of four characters.
func newRecoveryCode() string {
	b := make([]byte, 10)
	_, _ = rand.Read(b) // crypto/rand.Read never fails
	t := recoveryAlphabet.EncodeToString(b)
	return t[0:4] + "-" + t[4:8] + "-" + t[8:12] + "-" + t[12:16]
}

// recoveryHash is the SHA-256 of a code as typed, ignoring case, spaces and hyphens. 80 random bits need no slow hash.
func recoveryHash(code string) [32]byte {
	normal := strings.Map(func(r rune) rune {
		if r == '-' || r == ' ' {
			return -1
		}
		return r
	}, strings.ToLower(code))
	return sha256.Sum256([]byte(normal))
}

func (s *Service) insertRecoveryCodes(ctx context.Context, tx pg.Tx, user, account, site uuid.UUID, version int64) ([]string, error) {
	codes := make([]string, recoveryCodeCount)
	for i := range codes {
		codes[i] = newRecoveryCode()
		hash := recoveryHash(codes[i])
		if err := s.queries.InsertRecoveryCode(ctx, tx, InsertRecoveryCodeParams{
			ID: uuid.NewV7(), SiteID: site, AccountID: account, UserID: user, FactorVersion: version, CodeHash: hash[:],
		}); err != nil {
			return nil, err
		}
	}
	return codes, nil
}
