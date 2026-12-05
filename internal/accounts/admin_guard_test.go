package accounts_test

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"testing"
	"time"
	"uuid"

	"axiom/internal/accounts"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// grantRole gives user the built-in platform role named role, as the command line does.
func grantRole(t *testing.T, x site, user uuid.UUID, role string) {
	t.Helper()
	if err := pgtest.Run(t.Context(), x.database.Superuser, `INSERT INTO accounts.platform_grants (id, site_id, account_id, user_id, role_id)
		SELECT '`+uuid.NewV7().String()+`', u.site_id, u.account_id, u.id, r.id FROM accounts.users u, accounts.roles r
		WHERE u.id = '`+user.String()+`' AND r.name = '`+role+`' AND r.builtin`); err != nil {
		t.Fatal(err)
	}
}

// activeAdmins is how many users hold an unrevoked admin grant and may sign in.
func activeAdmins(t *testing.T, x site) string {
	t.Helper()
	return texts(t, x.db, platform, `SELECT count(*)::text FROM accounts.platform_grants g JOIN accounts.roles r ON r.id = g.role_id
		JOIN accounts.users u ON u.id = g.user_id WHERE r.name = 'admin' AND g.revoked_at IS NULL AND u.status = 'active'`)[0]
}

// changes is how many sign-in and platform-grant changes the audit log holds.
func changes(t *testing.T, x site) string {
	t.Helper()
	return texts(t, x.db, platform, `SELECT count(*)::text FROM platform.audit_log
		WHERE action IN ('user.sign_in_change', 'platform_grant.status_change')`)[0]
}

func setSignIn(t *testing.T, x site, by, user uuid.UUID, disabled bool) error {
	t.Helper()
	return x.db.Tx(t.Context(), platform, func(tx pg.Tx) error {
		return x.s.SetUserSignInDisabled(t.Context(), tx, audit.User(by), accounts.UserID(user), disabled, "test")
	})
}

// operator is a signed-in principal of user, a user of s1, for the operations that take one.
func operator(t *testing.T, x site, user uuid.UUID) accounts.Principal {
	t.Helper()
	account := texts(t, x.db, platform, "SELECT account_id::text FROM accounts.users WHERE id = '"+user.String()+"'")[0]
	return accounts.PrincipalForTest(accounts.SiteID(s1), accounts.AccountID(uuid.MustParse(account)), accounts.UserID(user))
}

func setGrant(t *testing.T, x site, by, user uuid.UUID, role string, revoked bool) error {
	t.Helper()
	p := operator(t, x, by)
	return x.db.Tx(t.Context(), platform, func(tx pg.Tx) error {
		return x.s.SetPlatformGrantRevoked(t.Context(), tx, p, accounts.UserID(user), role, revoked, "test")
	})
}

// TestAdministratorsCannotChangeTheirOwnAccess: an administrator's own sign-in and platform roles are not theirs to
// change, in either direction, and a refusal changes and records nothing.
func TestAdministratorsCannotChangeTheirOwnAccess(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	me := uuid.UUID(x.user)
	grantRole(t, x, me, "admin")
	grantRole(t, x, me, "support")
	grantRole(t, x, u1, "admin")
	for name, change := range map[string]func() error{
		"disable own sign-in":    func() error { return setSignIn(t, x, me, me, true) },
		"restore own sign-in":    func() error { return setSignIn(t, x, me, me, false) },
		"revoke own admin role":  func() error { return setGrant(t, x, me, me, "admin", true) },
		"revoke own other role":  func() error { return setGrant(t, x, me, me, "support", true) },
		"restore own admin role": func() error { return setGrant(t, x, me, me, "admin", false) },
	} {
		if err := change(); !errors.Is(err, accounts.ErrSelfChange) {
			t.Errorf("%s: %v, want ErrSelfChange", name, err)
		}
	}
	if got := activeAdmins(t, x); got != "2" {
		t.Errorf("%s active administrators after the refusals, want 2", got)
	}
	if got := changes(t, x); got != "0" {
		t.Errorf("%s audit entries after the refusals", got)
	}
}

// TestTheLastAdministratorStays: neither disabling sign-in nor revoking the admin role may leave the platform without
// an active administrator; a disabled administrator does not count, revoking another role of the last one is allowed,
// and once a second administrator may sign in the first can go.
func TestTheLastAdministratorStays(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	me := uuid.UUID(x.user)
	grantRole(t, x, u1, "admin") // u1 also holds the seed's grant g1 of the role "tester"
	expect := func(what string, err, want error) {
		t.Helper()
		if !errors.Is(err, want) {
			t.Errorf("%s: %v, want %v", what, err, want)
		}
	}
	expect("disabling the last administrator", setSignIn(t, x, me, u1, true), accounts.ErrLastAdmin)
	expect("revoking the last administrator's role", setGrant(t, x, me, u1, "admin", true), accounts.ErrLastAdmin)
	expect("revoking another role of the last administrator", setGrant(t, x, me, u1, "tester", true), nil)
	grantRole(t, x, me, "admin")
	expect("disabling the second administrator", setSignIn(t, x, u1, me, true), nil)
	expect("disabling the last one left signing in", setSignIn(t, x, me, u1, true), accounts.ErrLastAdmin)
	expect("revoking the role of the last one left signing in", setGrant(t, x, me, u1, "admin", true), accounts.ErrLastAdmin)
	expect("restoring the second administrator", setSignIn(t, x, u1, me, false), nil)
	expect("revoking the first administrator's role", setGrant(t, x, me, u1, "admin", true), nil)
	expect("disabling the one left", setSignIn(t, x, u1, me, true), accounts.ErrLastAdmin)
	if got := activeAdmins(t, x); got != "1" {
		t.Errorf("%s active administrators, want 1", got)
	}
}

// TestTwoAdministratorsRemovingEachOther: of two last administrators who remove each other at once, one by disabling
// sign-in and one by revoking the role, exactly one change lands. Both are held at the lock that queues such changes
// until both wait on it.
func TestTwoAdministratorsRemovingEachOther(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	me := uuid.UUID(x.user)
	grantRole(t, x, me, "admin")
	grantRole(t, x, u1, "admin")
	watcher, holder := x.admin(t), x.admin(t)
	held, release := make(chan struct{}), make(chan struct{})
	holding := make(chan error, 1)
	go func() {
		holding <- holder.Tx(t.Context(), pg.Scope{}, func(tx pg.Tx) error {
			// The lock the changes queue on (keepAnAdmin).
			if _, err := tx.Exec(t.Context(), `SELECT pg_advisory_xact_lock(hashtext('accounts.platform_admins'))`); err != nil {
				return err
			}
			close(held)
			<-release
			return nil
		})
	}()
	<-held
	results := make(chan error, 2)
	ctx := context.WithoutCancel(t.Context())
	go func() {
		results <- x.db.Tx(ctx, platform, func(tx pg.Tx) error {
			return x.s.SetUserSignInDisabled(ctx, tx, audit.User(me), accounts.UserID(u1), true, "test")
		})
	}()
	byU1 := operator(t, x, u1)
	go func() {
		results <- x.db.Tx(ctx, platform, func(tx pg.Tx) error {
			return x.s.SetPlatformGrantRevoked(ctx, tx, byU1, accounts.UserID(me), "admin", true, "test")
		})
	}()
	deadline := time.Now().Add(10 * time.Second)
	for locksWaitedFor(t, watcher) < 2 {
		if time.Now().After(deadline) {
			close(release)
			t.Fatal("the two changes never both waited for the administrators' lock")
		}
		time.Sleep(10 * time.Millisecond)
	}
	close(release)
	if err := <-holding; err != nil {
		t.Fatal(err)
	}
	landed, refused := 0, 0
	for range 2 {
		switch err := <-results; {
		case err == nil:
			landed++
		case errors.Is(err, accounts.ErrLastAdmin):
			refused++
		default:
			t.Errorf("a change: %v", err)
		}
	}
	if landed != 1 || refused != 1 {
		t.Errorf("%d changes landed and %d were refused, want one each", landed, refused)
	}
	if got := activeAdmins(t, x); got != "1" {
		t.Errorf("%s active administrators, want 1", got)
	}
}

// adminTwoStep is the registered user with two-step verification turned on from the admin: its secret, its admin
// session that passed it, the recovery codes, and a console session that passed it too.
func adminTwoStep(t *testing.T, x site) (string, accounts.Issued, []string, accounts.Issued) {
	t.Helper()
	key, mfa, codes := x.enableTOTP(t, admin, x.signIn(t, admin))
	x.advance(t)
	console, err := x.verify(t, console, x.signIn(t, console), accounts.TOTPCode(key, x.clock.Now()))
	if err != nil {
		t.Fatal(err)
	}
	return key, mfa, codes, console
}

// hostSession is a session and the host it was issued on.
type hostSession struct {
	host   string
	issued accounts.Issued
}

// expectSessions checks that each session authenticates with want (nil: it still works).
func expectSessions(t *testing.T, x site, when string, want error, sessions map[string]hostSession) {
	t.Helper()
	for name, s := range sessions {
		if _, err := x.principal(t, s.host, s.issued); !errors.Is(err, want) {
			t.Errorf("the %s session %s: %v, want %v", name, when, err, want)
		}
	}
}

// codeFailures is how many code failures the audit log holds.
func codeFailures(t *testing.T, x site) int {
	t.Helper()
	n, err := strconv.Atoi(texts(t, x.db, platform, "SELECT count(*)::text FROM platform.audit_log WHERE action = 'security.factor_failed'")[0])
	if err != nil {
		t.Fatal(err)
	}
	return n
}

// TestReplaceTOTPOnTheAdminRefusals: on the admin, a wrong current or new code changes nothing, ends no session, and
// each spends one of the user's code failures.
func TestReplaceTOTPOnTheAdminRefusals(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	_, mfa, codes, consoleSession := adminTwoStep(t, x)
	p := mustPrincipal(t, x, admin, mfa)
	version := x.factorVersion(t)
	secret, _ := x.s.BeginTOTP(p)
	x.advance(t)
	before := codeFailures(t, x) // enabling TOTP made two of its own
	for name, c := range map[string]accounts.FactorChange{
		"a wrong current code": {Secret: secret, CurrentCode: "000000", Code: accounts.TOTPCode(secret, x.clock.Now())},
		"a wrong new code":     {Secret: secret, CurrentCode: codes[0], Code: "000000"},
	} {
		if _, _, err := x.s.ReplaceTOTP(t.Context(), p, c); !errors.Is(err, accounts.ErrBadCode) {
			t.Errorf("%s: %v, want ErrBadCode", name, err)
		}
	}
	if got := codeFailures(t, x) - before; got != 2 {
		t.Errorf("the refusals recorded %d code failures, want 2", got)
	}
	if got := x.factorVersion(t); got != version {
		t.Errorf("factor version %s after the refusals, was %s", got, version)
	}
	expectSessions(t, x, "after the refusals", nil, map[string]hostSession{"admin": {admin, mfa}, "console": {console, consoleSession}})
}

// TestReplaceTOTPOnTheAdmin: the admin replaces the authenticator as the console does: an unused recovery code is proof
// enough, after which the old secret, the old codes and every other session, the console's included, have ended, the
// admin session it issued works, and the change is recorded once.
func TestReplaceTOTPOnTheAdmin(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	key, mfa, codes, consoleSession := adminTwoStep(t, x)
	p := mustPrincipal(t, x, admin, mfa)
	secret, _ := x.s.BeginTOTP(p)
	x.advance(t)
	issued, renewed, err := x.s.ReplaceTOTP(t.Context(), p, accounts.FactorChange{
		Secret: secret, CurrentCode: codes[0], Code: accounts.TOTPCode(secret, x.clock.Now()),
	})
	if err != nil || len(renewed) != 10 {
		t.Fatalf("replace with a recovery code: %v, %d codes", err, len(renewed))
	}
	if q, err := x.principal(t, admin, issued); err != nil || !q.Verified() {
		t.Errorf("the admin session the replacement issued: verified %v, %v", q.Verified(), err)
	}
	expectSessions(t, x, "before the replacement", accounts.ErrNoSession, map[string]hostSession{"admin": {admin, mfa}, "console": {console, consoleSession}})
	x.advance(t)
	for name, c := range map[string]struct {
		code string
		want error
	}{
		"an old recovery code":     {codes[1], accounts.ErrBadCode},
		"a code of the old secret": {accounts.TOTPCode(key, x.clock.Now()), accounts.ErrBadCode},
		"a code of the new secret": {accounts.TOTPCode(secret, x.clock.Now()), nil},
	} {
		if _, err := x.verify(t, admin, x.signIn(t, admin), c.code); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
	}
	if got := texts(t, x.db, platform, "SELECT count(*)::text FROM platform.audit_log WHERE action = 'user.totp_replace'"); got[0] != "1" {
		t.Errorf("%s replacement entries, want 1", got[0])
	}
}

// TestReplaceTOTPOnTheAdminAtOnce: two replacements from one admin session, one proved by a TOTP code and one by a
// recovery code, held at the user's lock until both wait there: one lands, the other finds the factors changed, and
// the factor version rises once.
func TestReplaceTOTPOnTheAdminAtOnce(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	key, mfa, codes, _ := adminTwoStep(t, x)
	p := mustPrincipal(t, x, admin, mfa)
	version := x.factorVersion(t)
	x.advance(t)
	watcher, holder := x.admin(t), x.admin(t)
	held, release := make(chan struct{}), make(chan struct{})
	holding := make(chan error, 1)
	go func() {
		holding <- holder.Tx(t.Context(), pg.Scope{}, func(tx pg.Tx) error {
			if _, err := tx.Exec(t.Context(), "SELECT 1 FROM accounts.users WHERE id = $1 FOR UPDATE", uuid.UUID(x.user)); err != nil {
				return err
			}
			close(held)
			<-release
			return nil
		})
	}()
	<-held
	results := make(chan error, 2)
	for _, current := range []string{accounts.TOTPCode(key, x.clock.Now()), codes[0]} {
		secret, _ := x.s.BeginTOTP(p)
		code := accounts.TOTPCode(secret, x.clock.Now())
		go func() {
			_, _, err := x.s.ReplaceTOTP(context.WithoutCancel(t.Context()), p, accounts.FactorChange{Secret: secret, CurrentCode: current, Code: code})
			results <- err
		}()
	}
	deadline := time.Now().Add(10 * time.Second)
	for locksWaitedFor(t, watcher) < 2 {
		if time.Now().After(deadline) {
			close(release)
			t.Fatal("the two replacements never both waited for the user's lock")
		}
		time.Sleep(10 * time.Millisecond)
	}
	close(release)
	if err := <-holding; err != nil {
		t.Fatal(err)
	}
	won := 0
	for range 2 {
		if err := <-results; err == nil {
			won++
		} else if !errors.Is(err, accounts.ErrBadCredentials) {
			t.Errorf("the losing replacement: %v", err)
		}
	}
	if won != 1 {
		t.Errorf("%d of two replacements at once landed", won)
	}
	if got := texts(t, x.db, platform, "SELECT (factor_version - "+version+")::text FROM accounts.users WHERE id = '"+uuidString(x.user)+"'"); got[0] != "1" {
		t.Errorf("the factor version rose by %s, want 1", got[0])
	}
}

// adminSessionView is what TestSessionInfoOnTheAdmin compares of a session.
type adminSessionView struct {
	MaxAge, Idle time.Duration
	TOTP         bool
	CodesLeft    int
	Roles        string
}

func viewOf(info accounts.SessionInfo) adminSessionView {
	return adminSessionView{
		MaxAge: info.MaxExpiresAt.Sub(info.SignedInAt), Idle: info.IdleTimeout, TOTP: info.TOTP,
		CodesLeft: info.RecoveryCodesLeft, Roles: strings.Join(info.PlatformRoles, ","),
	}
}

// TestSessionInfoOnTheAdmin: the admin session tells when it began, how long it may idle, the latest it lasts (the
// defaults: 30 minutes and 12 hours), how many recovery codes still work and the platform roles held, sorted.
func TestSessionInfoOnTheAdmin(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	plain, err := x.s.SessionInfo(t.Context(), mustPrincipal(t, x, admin, x.signIn(t, admin)))
	if err != nil {
		t.Fatal(err)
	}
	if got, want := viewOf(plain), (adminSessionView{MaxAge: 12 * time.Hour, Idle: 30 * time.Minute}); got != want {
		t.Errorf("a password session without a grant: %+v, want %+v", got, want)
	}
	grantRole(t, x, uuid.UUID(x.user), "support")
	grantRole(t, x, uuid.UUID(x.user), "admin")
	_, mfa, codes := x.enableTOTP(t, admin, x.signIn(t, admin))
	if _, err := x.verify(t, admin, x.signIn(t, admin), codes[0]); err != nil {
		t.Fatal(err)
	}
	info, err := x.s.SessionInfo(t.Context(), mustPrincipal(t, x, admin, mfa))
	if err != nil {
		t.Fatal(err)
	}
	want := adminSessionView{MaxAge: 12 * time.Hour, Idle: 30 * time.Minute, TOTP: true, CodesLeft: 9, Roles: "admin,support"}
	if got := viewOf(info); got != want {
		t.Errorf("a verified session with one code used: %+v, want %+v", got, want)
	}
	created := texts(t, x.db, platform, "SELECT (extract(epoch FROM created_at) * 1e6)::bigint::text FROM accounts.sessions WHERE id = '"+uuidString(mfa.SessionID())+"'")[0]
	if got := strconv.FormatInt(info.SignedInAt.UnixMicro(), 10); got != created {
		t.Errorf("signed in at %s µs, the session was made at %s µs", got, created)
	}
}

// deactivate is the registered user deactivating their own account from the console, with nothing to settle.
func deactivate(ctx context.Context, x site, p accounts.Principal) error {
	return x.s.Deactivate(ctx, p, accounts.Deactivation{Confirm: x.email, Password: password},
		func(context.Context, pg.Tx, uuid.UUID, uuid.UUID) error { return nil })
}

// TestTheLastAdministratorCannotDeactivate: the last active administrator's own deactivation from the console is
// refused before anything changes, although their account's scope sees no other administrator; once another one may
// sign in, it goes through.
func TestTheLastAdministratorCannotDeactivate(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	grantRole(t, x, uuid.UUID(x.user), "admin")
	p := mustPrincipal(t, x, console, x.signIn(t, console))
	if err := deactivate(t.Context(), x, p); !errors.Is(err, accounts.ErrLastAdmin) {
		t.Fatalf("the last administrator deactivating: %v, want ErrLastAdmin", err)
	}
	if got := activeAdmins(t, x); got != "1" {
		t.Errorf("%s active administrators after the refusal, want 1", got)
	}
	x.signIn(t, console) // still able to sign in
	grantRole(t, x, u1, "admin")
	if err := deactivate(t.Context(), x, p); err != nil {
		t.Fatalf("deactivating with another administrator: %v", err)
	}
	if got := activeAdmins(t, x); got != "1" {
		t.Errorf("%s active administrators after the deactivation, want 1", got)
	}
}

// TestRevokeAndDeactivationRace: of the last two administrators, one deactivating from the console while another
// operator revokes the other's admin role, held at the administrators' lock until both wait there: exactly one lands.
func TestRevokeAndDeactivationRace(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	grantRole(t, x, uuid.UUID(x.user), "admin")
	grantRole(t, x, u1, "admin")
	p := mustPrincipal(t, x, console, x.signIn(t, console))
	operator := accounts.PrincipalForTest(accounts.SiteID(s2), accounts.AccountID(a2), accounts.UserID(u2))
	watcher, holder := x.admin(t), x.admin(t)
	held, release := make(chan struct{}), make(chan struct{})
	holding := make(chan error, 1)
	go func() {
		holding <- holder.Tx(t.Context(), pg.Scope{}, func(tx pg.Tx) error {
			if _, err := tx.Exec(t.Context(), `SELECT pg_advisory_xact_lock(hashtext('accounts.platform_admins'))`); err != nil {
				return err
			}
			close(held)
			<-release
			return nil
		})
	}()
	<-held
	ctx := context.WithoutCancel(t.Context())
	results := make(chan error, 2)
	go func() { results <- deactivate(ctx, x, p) }()
	go func() {
		results <- x.db.Tx(ctx, platform, func(tx pg.Tx) error {
			return x.s.SetPlatformGrantRevoked(ctx, tx, operator, accounts.UserID(u1), "admin", true, "test")
		})
	}()
	deadline := time.Now().Add(20 * time.Second)
	for locksWaitedFor(t, watcher) < 2 {
		if time.Now().After(deadline) {
			close(release)
			t.Fatal("the deactivation and the revoke never both waited for the administrators' lock")
		}
		time.Sleep(10 * time.Millisecond)
	}
	close(release)
	if err := <-holding; err != nil {
		t.Fatal(err)
	}
	landed := 0
	for range 2 {
		if err := <-results; err == nil {
			landed++
		} else if !errors.Is(err, accounts.ErrLastAdmin) {
			t.Errorf("the refused change: %v", err)
		}
	}
	if got := activeAdmins(t, x); landed != 1 || got != "1" {
		t.Errorf("%d changes landed leaving %s active administrators, want one and one", landed, got)
	}
}
