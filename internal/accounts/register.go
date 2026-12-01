package accounts

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	netmail "net/mail"
	"net/netip"
	"strings"
	"time"
	"uuid"

	"axiom/internal/platform"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

var (
	// ErrInvalidInvite is an invite code a registration cannot use: given but neither an active user's invite code on
	// the site nor a usable registration code of it, or none on an invite-only site.
	ErrInvalidInvite = errors.New("accounts: invalid invite code")
	// ErrEmailTaken is an email already registered on the site.
	ErrEmailTaken = errors.New("accounts: email already registered")
	// ErrWeakPassword is a password shorter than 12 characters or longer than 256.
	ErrWeakPassword = errors.New("accounts: password must be 12 to 256 characters")
	// ErrBadEmail is an address outside the printable ASCII mailbox syntax accepted by registration and mail.
	ErrBadEmail = errors.New("accounts: not an email address")
	// ErrRegistrationClosed is a site that does not accept new registrations.
	ErrRegistrationClosed = errors.New("accounts: registration is closed")
	// ErrHumanCheck is a registration without a proof of work that meets the site's difficulty.
	ErrHumanCheck = errors.New("accounts: human check failed")
)

// OpenedFunc runs in the transaction that opens an account, once the account exists, so that a module above accounts
// can give the account what it needs to exist there too (billing's balance row) and the account is never seen
// without it. cmd/axiom supplies it: accounts may not import the modules above it.
type OpenedFunc func(ctx context.Context, tx pg.Tx, site, account uuid.UUID) error

// KeyPresetFunc is the routing preset a call key is bound to, in the transaction that makes or changes the key: the
// chosen one, once checked that the key may use it, or with none chosen the default of the layers its workspace is in;
// currency is the site's. cmd/axiom supplies routing's: accounts may not import the modules above it, and stores the
// ID without knowing what it names.
type KeyPresetFunc func(ctx context.Context, tx pg.Tx, site, account, workspace uuid.UUID, currency platform.Currency, chosen *uuid.UUID) (uuid.UUID, error)

// RegisterRequest is a registration at a console domain.
type RegisterRequest struct {
	Host, Email, Password string
	// InviteCode is a user's invite code or an operator's registration code; empty is none.
	InviteCode string
	// EmailCode is the code SendRegistrationCode mailed, which a site that verifies addresses needs.
	EmailCode string
	// HumanCheck is the proof of work, which a site that checks needs here when it does not verify addresses.
	HumanCheck string
	// Consent names the current legal documents the person accepted; a site with documents refuses a registration
	// that does not name all of them at their current versions.
	Consent   []DocumentVersion
	ClientIP  netip.Addr
	UserAgent string
}

// RegisterResult is the user a registration made and the console session it signed them in with.
type RegisterResult struct {
	User    UserID
	Session Issued
}

// Register makes a user at the request's console domain and signs them in, as the site's mode, read from the database,
// allows: open takes an invite code or none, invite needs one, closed refuses. A given code that is neither a user's
// nor a usable registration code is ErrInvalidInvite, never ignored. Where the site verifies addresses, the mailed code
// is checked first in a transaction of its own, so a wrong one counts against it even though nothing is registered;
// otherwise an open registration is started by this request, which spends the human check and the email domain's
// attempt (an invite-only one is gated by its code). Every request spends one of the IP's attempts.
func (s *Service) Register(ctx context.Context, r RegisterRequest) (out RegisterResult, err error) {
	d, snap, err := s.domain(r.Host)
	if err != nil {
		return RegisterResult{}, err
	}
	if d.surface != Console {
		return RegisterResult{}, ErrUnknownHost
	}
	event := securityAttempt{site: d.site, surface: d.surface}
	defer func() { s.failed(ctx, event, "security.registration_failed", &err) }()
	if err := s.fromIP(ctx, d.site, r.ClientIP); err != nil {
		return RegisterResult{}, err
	}
	mode, verify, err := s.registrationOpen(ctx, r.Host, d)
	if err != nil {
		return RegisterResult{}, err
	}
	site := snap.sites[d.site]
	email := normalEmail(r.Email)
	if err := registrant(site, email, r.Password); err != nil {
		return RegisterResult{}, err
	}
	a := admission{
		site: site, surface: d.surface, email: email, emailHash: emailHash(email), invite: r.InviteCode,
		humanCheck: r.HumanCheck, consent: r.Consent, role: snap.roleIDs["owner"], ip: r.ClientIP, userAgent: r.UserAgent,
	}
	if a.codeHash, err = s.registrationProof(ctx, a, mode, verify, r); err != nil {
		return RegisterResult{}, err
	}
	if err := s.hash(ctx, func() { a.passwordHash = hashPassword(r.Password) }); err != nil {
		return RegisterResult{}, err
	}
	err = s.db.Tx(ctx, pg.SiteScope(uuid.UUID(d.site)), func(tx pg.Tx) error {
		out, err = s.admit(ctx, tx, a)
		return err
	})
	if constraint, ok := pg.Duplicate(err); ok && constraint == "users_site_id_email_key" {
		return RegisterResult{}, ErrEmailTaken
	}
	if err != nil {
		return RegisterResult{}, fmt.Errorf("register: %w", err)
	}
	return out, nil
}

// registrant refuses an address or password registration does not take, or an address whose domain the site's lists
// refuse; the lists are an abuse response, so they hold in every mode.
func registrant(site Site, email, password string) error {
	if !emailAllowed(email) {
		return ErrBadEmail
	}
	if !passwordAllowed(password) {
		return ErrWeakPassword
	}
	if !domainPermitted(site, domainOf(email)) {
		return ErrEmailDomainNotAllowed
	}
	return nil
}

// registrationOpen refuses a console domain whose site does not register now, read from the database: a closed site
// cannot be admitted from a stale snapshot, and a domain moved to another site waits for the reload rather than
// register in two scopes. It reports the mode and whether the site verifies addresses.
func (s *Service) registrationOpen(ctx context.Context, host string, d domain) (mode string, verify bool, err error) {
	var row RegistrationSiteRow
	var settings RegistrationSettingsRow
	err = s.db.Tx(ctx, pg.Scope{}, func(tx pg.Tx) error {
		if row, err = s.queries.RegistrationSite(ctx, tx, strings.ToLower(host)); err != nil {
			return err
		}
		if SiteID(row.SiteID) != d.site {
			return ErrUnknownHost
		}
		return nil
	})
	if errors.Is(err, pg.ErrNoRows) {
		return "", false, ErrUnknownHost
	}
	if err != nil {
		return "", false, fmt.Errorf("register: %w", err)
	}
	if row.Registration == "closed" {
		return "", false, ErrRegistrationClosed
	}
	if err := s.db.Tx(ctx, pg.SiteScope(row.SiteID), func(tx pg.Tx) error {
		settings, err = s.queries.RegistrationSettings(ctx, tx, row.SiteID)
		return err
	}); err != nil {
		return "", false, fmt.Errorf("register: %w", err)
	}
	return row.Registration, boolSetting(settings.EmailVerification, defaultEmailVerification), nil
}

// registrationProof is what a registration shows before its transaction: the mailed code where the site verifies
// addresses, whose hash it returns for the transaction to spend; otherwise, on an open site, what starts a registration.
func (s *Service) registrationProof(ctx context.Context, a admission, mode string, verify bool, r RegisterRequest) ([]byte, error) {
	if verify {
		return s.checkEmailCode(ctx, a.site.ID, a.emailHash, r.EmailCode)
	}
	if mode == "open" {
		return nil, s.registrationStarted(ctx, a.site, a.email, r.HumanCheck)
	}
	return nil, nil
}

// registrationStarted spends what the request that starts a registration spends: the site's proof of work, bound to
// the site and the address, and one of the email domain's attempts.
func (s *Service) registrationStarted(ctx context.Context, site Site, email, nonce string) error {
	if site.RegistrationHumanCheck && !proofWorked(site.ID, email, nonce, site.RegistrationHumanCheckBits) {
		return ErrHumanCheck
	}
	return s.domainLimit(ctx, site.ID, domainOf(email), site.limits)
}

// domainLimit spends one of the email domain's registrations on the site. Like the IP's attempts it is counted in the
// shared store while it answers, and each registration counts: a success does not give it back.
func (s *Service) domainLimit(ctx context.Context, site SiteID, emailDomain string, l limits) error {
	limit := loginLimit[siteEmail]{
		bucket: s.guards.domains, key: siteEmail{site, emailDomain}, site: site, kind: domainKind, value: emailDomain,
		size: l.domainBurst, per: time.Hour / time.Duration(l.domainPerHour),
	}
	if _, wait := takeAttempt(s, ctx, limit); wait > 0 {
		return &TooManyAttempts{RetryAfter: wait}
	}
	return nil
}

// admission is a registration checked outside its transaction: the address, its code's hash where the site verified
// it, the password's hash, and what the transaction still decides by (the invite code, the proof of work and the
// consent).
type admission struct {
	site                Site
	surface             Surface
	email, passwordHash string
	emailHash, codeHash []byte
	invite, humanCheck  string
	consent             []DocumentVersion
	role                uuid.UUID
	ip                  netip.Addr
	userAgent           string
}

// admit is the registration's transaction, in the site's scope, since it locks the site's registration code and reads
// its inviter beside writing the new account. It makes the user that admitted allows, with their account, workspace,
// balance and acceptances, and issues their console session. A user registers once, so the session is a password
// session at factor version 1, with no second factor to wait for.
func (s *Service) admit(ctx context.Context, tx pg.Tx, a admission) (RegisterResult, error) {
	n, err := s.admitted(ctx, tx, a)
	if err != nil {
		return RegisterResult{}, err
	}
	if err := createUser(ctx, tx, s.queries, s.opened, n); err != nil {
		return RegisterResult{}, err
	}
	issued, err := s.issue(ctx, tx, newSession{
		user: n.id, account: n.account, site: a.site, surface: a.surface, level: levelPassword, factorVersion: 1,
		ip: a.ip, userAgent: a.userAgent,
	})
	if err != nil {
		return RegisterResult{}, err
	}
	success := securityAttempt{site: a.site.ID, user: n.id, account: n.account, session: issued.session, surface: a.surface}
	if err := success.record(ctx, tx, "security.registration"); err != nil {
		return RegisterResult{}, err
	}
	return RegisterResult{User: UserID(n.id), Session: issued}, nil
}

// admitted holds the registration to the site's policy as it is once the site row is share-locked, read in a later
// statement so every change committed before the lock is seen whole: closed refuses; an email check spends the mailed
// code, which a request that started without the check never has; an open site without it needs the proof of work
// unless the address was proved, which a request that started invite-only never solved; and the mode decides the invite code. It returns the user to
// make, with the site's default tier and the documents accepted.
func (s *Service) admitted(ctx context.Context, tx pg.Tx, a admission) (newUser, error) {
	site := uuid.UUID(a.site.ID)
	if err := s.queries.LockRegistrationSite(ctx, tx, site); err != nil {
		return newUser{}, fmt.Errorf("lock the site: %w", err)
	}
	settings, err := s.queries.RegistrationSettings(ctx, tx, site)
	if err != nil {
		return newUser{}, fmt.Errorf("read the registration settings: %w", err)
	}
	n := newUser{
		id: uuid.NewV7(), account: uuid.NewV7(), site: site, tier: settings.DefaultTierID, role: a.role,
		email: a.email, passwordHash: a.passwordHash,
	}
	switch {
	case settings.Registration == "closed":
		return newUser{}, ErrRegistrationClosed
	case boolSetting(settings.EmailVerification, defaultEmailVerification):
		if err := s.spendEmailCode(ctx, tx, site, a.emailHash, a.codeHash); err != nil {
			return newUser{}, err
		}
		n.verified = new(s.now())
	case settings.Registration == "open" && a.codeHash == nil && a.site.RegistrationHumanCheck &&
		!proofWorked(a.site.ID, a.email, a.humanCheck, a.site.RegistrationHumanCheckBits):
		return newUser{}, ErrHumanCheck
	}
	if err := s.redeemInvite(ctx, tx, site, settings.Registration, a.invite, &n); err != nil {
		return newUser{}, err
	}
	n.consent, err = s.currentVersionsAccepted(ctx, tx, a.site.ID, a.consent)
	return n, err
}

// spendEmailCode marks used the code checked before the transaction, so it registers one user. A code the check did not
// see (the site began verifying since), or one replaced, failed out or expired since, is ErrEmailCodeExpired.
func (s *Service) spendEmailCode(ctx context.Context, tx pg.Tx, site uuid.UUID, email, code []byte) error {
	if code == nil {
		return ErrEmailCodeExpired
	}
	n, err := s.queries.SpendEmailCode(ctx, tx, SpendEmailCodeParams{SiteID: site, EmailHash: email, CodeHash: code})
	if err != nil {
		return fmt.Errorf("spend the email code: %w", err)
	}
	if n != 1 {
		return ErrEmailCodeExpired
	}
	return nil
}

// redeemInvite applies the mode's rule to the code given: an operator's registration code takes one of its uses and
// names no inviter, a user's invite code names that user as n's inviter, and no code is allowed only on an open site. A
// value given that is only separators is a code given, and not a usable one. The two kinds are told apart by length
// (registrationCodeChars against a user's 16), so neither can be mistaken for the other.
func (s *Service) redeemInvite(ctx context.Context, tx pg.Tx, site uuid.UUID, mode, given string, n *newUser) error {
	code := normalCode(given)
	switch {
	case code == "" && (given != "" || mode == "invite"):
		return ErrInvalidInvite
	case code == "":
		return nil
	case len(code) == registrationCodeChars:
		return s.useRegistrationCode(ctx, tx, site, code)
	}
	inviters, err := s.queries.RegistrationInviter(ctx, tx, RegistrationInviterParams{SiteID: site, Code: code})
	if err != nil {
		return fmt.Errorf("read the inviter: %w", err)
	}
	if len(inviters) == 0 {
		return ErrInvalidInvite
	}
	n.inviter = &inviters[0]
	return nil
}

// useRegistrationCode takes one use of an operator's code under its row's lock: concurrent registrations with the same
// code take their uses one after another, so they never admit more than max_uses. A revoked, expired or used-up code is
// ErrInvalidInvite.
func (s *Service) useRegistrationCode(ctx context.Context, tx pg.Tx, site uuid.UUID, code string) error {
	hash := recoveryHash(code)
	rows, err := s.queries.LockRegistrationCode(ctx, tx, LockRegistrationCodeParams{SiteID: site, CodeHash: hash[:]})
	if err != nil {
		return fmt.Errorf("lock the registration code: %w", err)
	}
	if s.registrationCodeLocked != nil {
		s.registrationCodeLocked()
	}
	if len(rows) == 0 || !rows[0].Usable || rows[0].MaxUses != nil && rows[0].Uses >= *rows[0].MaxUses {
		return ErrInvalidInvite
	}
	return s.queries.UseRegistrationCode(ctx, tx, UseRegistrationCodeParams{ID: rows[0].ID, Uses: rows[0].Uses + 1})
}

// normalCode is an invite or registration code as typed, ignoring case, spaces and hyphens: both kinds are written in
// recoveryAlphabet's lower case, and the page shows a registration code in hyphenated groups.
func normalCode(code string) string {
	return strings.Map(func(r rune) rune {
		if r == '-' || r == ' ' || r == '\t' {
			return -1
		}
		return r
	}, strings.ToLower(code))
}

// emailHash is how a normalized address names its mailed code.
func emailHash(email string) []byte {
	sum := sha256.Sum256([]byte(email))
	return sum[:]
}

// newUser is a user and the personal account that comes with them. inviter is nil for a user the command line makes and
// for a registration without a user's invite code.
type newUser struct {
	id, account, site, tier, role uuid.UUID
	email, passwordHash           string
	inviter                       *uuid.UUID
	verified                      *time.Time
	// consent is the legal documents this registration accepted; empty for a user the command line makes.
	consent []DocumentVersion
}

// createUser inserts n's account, its tenant registration, its default workspace, the user and the user as the
// account's owner in tx, which must hold the new account's scope or its site's, then runs opened. Registration and the command line
// make users through this one body.
func createUser(ctx context.Context, tx pg.Tx, q *Queries, opened OpenedFunc, n newUser) error {
	for _, step := range []func() error{
		func() error {
			return q.InsertAccount(ctx, tx, InsertAccountParams{ID: n.account, SiteID: n.site, Name: truncate(n.email, 100), TierID: n.tier})
		},
		func() error { return audit.RegisterAccount(ctx, tx, n.site, n.account) },
		func() error {
			return q.InsertDefaultWorkspace(ctx, tx, InsertDefaultWorkspaceParams{ID: uuid.NewV7(), SiteID: n.site, AccountID: n.account})
		},
		func() error {
			return q.InsertUser(ctx, tx, InsertUserParams{
				ID: n.id, SiteID: n.site, AccountID: n.account, Email: n.email, PasswordHash: n.passwordHash,
				InviteCode: newInviteCode(), InviterUserID: n.inviter, EmailVerifiedAt: n.verified,
			})
		},
		func() error {
			return insertLegalAcceptances(ctx, tx, q, SiteID(n.site), AccountID(n.account), UserID(n.id), n.consent)
		},
		func() error {
			return q.InsertOwner(ctx, tx, InsertOwnerParams{SiteID: n.site, AccountID: n.account, UserID: n.id, RoleID: n.role})
		},
		func() error {
			if opened == nil {
				return nil
			}
			return opened(ctx, tx, n.site, n.account)
		},
	} {
		if err := step(); err != nil {
			return err
		}
	}
	return nil
}

// emailAllowed reports whether email, already normalized, is one the users table takes: 3 to 254 printable ASCII
// characters (what lower() and the length check agree on in every locale), parseable as that exact mailbox.
func emailAllowed(email string) bool {
	if len(email) < 3 || len(email) > 254 {
		return false
	}
	for i := range len(email) {
		if email[i] <= ' ' || email[i] > '~' {
			return false
		}
	}
	address, err := netmail.ParseAddress(email)
	return err == nil && address.Address == email
}

// newInviteCode is a user's own invite code: 16 characters, 80 random bits.
func newInviteCode() string {
	return strings.ReplaceAll(newRecoveryCode(), "-", "")
}
