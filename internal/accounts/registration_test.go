package accounts_test

import (
	"context"
	"errors"
	"log/slog"
	"net/mail"
	"net/netip"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"axiom/internal/accounts"
	axmail "axiom/internal/platform/mail"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// openBits is the proof of work the tests set: low enough that ProofNonce solves it at once.
const openBits = 12

type registrationWorld struct {
	site
	registration *accounts.Registration
}

// registrationSite is a seeded site whose node sends mail: the mail stays in the outbox, where the test reads it.
func registrationSite(t *testing.T) registrationWorld {
	t.Helper()
	x := newTestSite(t)
	registration := registrationFor(t, x)
	x.s.UseRegistration(registration)
	return registrationWorld{x, registration}
}

// registrationFor makes a mailer and the registration cleanup on a queue started with the notifications queue paused:
// the mail jobs stay queued, and the test runs the cleanup itself.
func registrationFor(t *testing.T, x site) *accounts.Registration {
	t.Helper()
	logger := slog.New(slog.DiscardHandler)
	queue := x.db.NewQueue(logger, platform, nil)
	mailer, err := axmail.Register(t.Context(), x.db, queue, axmail.Config{
		Host: "localhost", Port: 1, From: mail.Address{Address: "no-reply@example.com"},
	}, nil, nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	registration, err := accounts.RegisterRegistration(x.db, queue, mailer, platform, logger)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := exec(t, x.db, platform, "INSERT INTO river.river_queue (name, paused_at) VALUES ('notifications', now()) ON CONFLICT (name) DO UPDATE SET paused_at = now()"); err != nil {
		t.Fatal(err)
	}
	if err := queue.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(t.Context()), 10*time.Second)
		defer cancel()
		if err := queue.Stop(ctx); err != nil {
			t.Error(err)
		}
	})
	return registration
}

// rules sets s1's registration mode and email check, with the human check off and room in the domain's bucket unless
// the test sets them, and reloads the node.
func (x site) rules(t *testing.T, mode string, verify bool, extra ...string) {
	t.Helper()
	statements := append([]string{
		"UPDATE accounts.sites SET registration = '" + mode + "' WHERE id = :s1",
		`INSERT INTO accounts.site_settings (site_id, registration_email_verification, registration_human_check,
			registration_human_check_bits, registration_domain_burst, registration_domain_per_hour)
		VALUES (:s1, ` + strconv.FormatBool(verify) + `, false, ` + itoa(openBits) + `, 100, 1000)
		ON CONFLICT (site_id) DO UPDATE SET registration_email_verification = excluded.registration_email_verification,
			registration_human_check = false, registration_human_check_bits = excluded.registration_human_check_bits,
			registration_domain_burst = 100, registration_domain_per_hour = 1000`,
	}, extra...)
	for _, statement := range statements {
		if err := pgtest.Run(t.Context(), x.database.Superuser, ids.Replace(statement)); err != nil {
			t.Fatal(err)
		}
	}
	if err := x.s.Reload(t.Context()); err != nil {
		t.Fatal(err)
	}
}

func itoa(v int) string { return strconv.Itoa(v) }

func count(t *testing.T, db *pg.DB, query string) int {
	t.Helper()
	var n int
	if err := db.Tx(t.Context(), platform, func(tx pg.Tx) error {
		return tx.QueryRow(t.Context(), query).Scan(&n)
	}); err != nil {
		t.Fatal(err)
	}
	return n
}

// register registers email on s1 with the code and email code given.
func (x site) register(t *testing.T, email, invite, emailCode string) (accounts.RegisterResult, error) {
	t.Helper()
	return x.s.Register(t.Context(), accounts.RegisterRequest{
		Host: console, Email: email, Password: password, InviteCode: invite, EmailCode: emailCode, ClientIP: client,
	})
}

// sendCode asks for email's code on s1.
func (x site) sendCode(t *testing.T, email string) error {
	t.Helper()
	return x.s.SendRegistrationCode(t.Context(), accounts.SendCodeRequest{Host: console, Email: email, Language: "en", ClientIP: client})
}

// mail is the text of the latest mail queued for email.
func (x site) mail(t *testing.T, email string) string {
	t.Helper()
	var body string
	if err := x.db.Tx(t.Context(), platform, func(tx pg.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT text_body FROM platform.mail_outbox
			WHERE recipient = $1 ORDER BY created_at DESC LIMIT 1`, "<"+strings.ToLower(strings.TrimSpace(email))+">").Scan(&body)
	}); err != nil {
		t.Fatal(err)
	}
	return body
}

var sixDigits = regexp.MustCompile(`(?m)^[0-9]{6}$`)

// code is the code in the latest mail for email.
func (x site) code(t *testing.T, email string) string {
	t.Helper()
	code := sixDigits.FindString(x.mail(t, email))
	if code == "" {
		t.Fatalf("the mail for %s has no code: %q", email, x.mail(t, email))
	}
	return code
}

// adminCode makes an operator's code on s1.
func (x site) adminCode(t *testing.T, n accounts.NewRegistrationCode) accounts.RegistrationCode {
	t.Helper()
	var c accounts.RegistrationCode
	if err := x.db.Tx(t.Context(), platform, func(tx pg.Tx) (err error) {
		c, err = x.s.CreateRegistrationCode(t.Context(), tx, operatorActor, accounts.SiteID(s1), n, "for the test")
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return c
}

// TestRegistrationModesAndCodes: what each mode does with each kind of code. A user's code records its user as the
// inviter; an operator's code takes a use and records none; a code that is given and matches nothing is refused in
// every mode, never ignored; no code is refused only on an invite-only site; a closed site refuses everything. Every
// success signs the user in.
func TestRegistrationModesAndCodes(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	userCode := inviteCode(t, x.db, ":u1")
	type kind int
	const (
		none kind = iota
		user
		operator
		unknown
		otherSite
	)
	codeOf := map[kind]func() string{
		none:      func() string { return "" },
		user:      func() string { return strings.ToUpper(userCode) },
		operator:  func() string { return x.adminCode(t, accounts.NewRegistrationCode{}).Code },
		unknown:   func() string { return "nosuchcode0000aa" },
		otherSite: func() string { return inviteCode(t, x.db, ":u2") },
	}
	for i, c := range []struct {
		mode string
		code kind
		want error
	}{
		{"open", none, nil},
		{"open", user, nil},
		{"open", operator, nil},
		{"open", unknown, accounts.ErrInvalidInvite},
		{"open", otherSite, accounts.ErrInvalidInvite},
		{"invite", none, accounts.ErrInvalidInvite},
		{"invite", user, nil},
		{"invite", operator, nil},
		{"invite", unknown, accounts.ErrInvalidInvite},
		{"closed", user, accounts.ErrRegistrationClosed},
		{"closed", operator, accounts.ErrRegistrationClosed},
	} {
		x.rules(t, c.mode, false)
		email := "mode" + itoa(i) + "@example.com"
		out, err := x.register(t, email, codeOf[c.code](), "")
		if !errors.Is(err, c.want) {
			t.Errorf("%s with code kind %d: %v, want %v", c.mode, c.code, err, c.want)
			continue
		}
		if err != nil {
			if n := count(t, x.db, "SELECT count(*) FROM accounts.users WHERE email = '"+email+"'"); n != 0 {
				t.Errorf("%s with code kind %d: a refused registration left %d users", c.mode, c.code, n)
			}
			continue
		}
		if _, err := x.principal(t, console, out.Session); err != nil {
			t.Errorf("%s with code kind %d: the registration's session is not signed in: %v", c.mode, c.code, err)
		}
		inviter := texts(t, x.db, platform, "SELECT coalesce(inviter_user_id::text, '') FROM accounts.users WHERE email = '"+email+"'")[0]
		if want := map[bool]string{true: ids.Replace(":u1"), false: ""}[c.code == user]; inviter != strings.Trim(want, "'") {
			t.Errorf("%s with code kind %d: inviter %q, want %q", c.mode, c.code, inviter, want)
		}
	}
}

// TestEmailCodeRegistration: on a site that verifies addresses the mail holds six digits and no link, registration
// needs them, and the code registers one user, whose address is marked verified.
func TestEmailCodeRegistration(t *testing.T) {
	t.Parallel()
	x := registrationSite(t)
	x.rules(t, "open", true)
	const email = "coded@example.com"
	if err := x.sendCode(t, email); err != nil {
		t.Fatal(err)
	}
	body := x.mail(t, email)
	if strings.Contains(body, "http") || strings.Contains(body, "/console/") {
		t.Errorf("the mail carries a link: %q", body)
	}
	code := x.code(t, email)
	for name, typed := range map[string]string{"none": "", "malformed": "12ab56", "wrong": wrongCode(code)} {
		if _, err := x.register(t, email, "", typed); !errors.Is(err, accounts.ErrInvalidEmailCode) {
			t.Errorf("%s: %v, want ErrInvalidEmailCode", name, err)
		}
	}
	out, err := x.register(t, " Coded@Example.com ", "", code)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := x.principal(t, console, out.Session); err != nil {
		t.Errorf("not signed in: %v", err)
	}
	if n := count(t, x.db, "SELECT count(*) FROM accounts.users WHERE email = '"+email+"' AND email_verified_at IS NOT NULL"); n != 1 {
		t.Errorf("verified users = %d, want 1", n)
	}
	if _, err := x.register(t, "other"+email, "", code); !errors.Is(err, accounts.ErrEmailCodeExpired) {
		t.Errorf("the code for another address: %v", err)
	}
	if n := count(t, x.db, "SELECT count(*) FROM accounts.registration_email_codes"); n != 0 {
		t.Errorf("codes left = %d, want the spent one gone", n)
	}
}

func wrongCode(code string) string {
	if code == "000000" {
		return "000001"
	}
	return "000000"
}

// TestEmailCodeResend: a resend within the minute is refused with the wait left and keeps the code; one after it
// replaces the code; a code past its ten minutes is spent.
func TestEmailCodeResend(t *testing.T) {
	t.Parallel()
	x := registrationSite(t)
	x.rules(t, "invite", true)
	invite := inviteCode(t, x.db, ":u1")
	const email = "life@example.com"
	if err := x.sendCode(t, email); err != nil {
		t.Fatal(err)
	}
	first := x.code(t, email)
	var wait *accounts.TooManyAttempts
	if err := x.sendCode(t, email); !errors.As(err, &wait) || wait.RetryAfter <= 0 || wait.RetryAfter > time.Minute {
		t.Fatalf("a resend within the minute: %v", err)
	}
	x.backdateCodes(t, "sent_at", "61 seconds")
	if err := x.sendCode(t, email); err != nil {
		t.Fatalf("a resend after the minute: %v", err)
	}
	second := x.code(t, email)
	if first != second {
		if _, err := x.register(t, email, invite, first); !errors.Is(err, accounts.ErrInvalidEmailCode) {
			t.Errorf("the replaced code: %v", err)
		}
	}
	x.backdateCodes(t, "expires_at", "10 minutes")
	if _, err := x.register(t, email, invite, second); !errors.Is(err, accounts.ErrEmailCodeExpired) {
		t.Errorf("an expired code: %v", err)
	}
}

// TestEmailCodeFailures: the fifth wrong code spends the code, and says so; the right one is then refused too.
func TestEmailCodeFailures(t *testing.T) {
	t.Parallel()
	x := registrationSite(t)
	x.rules(t, "invite", true)
	invite := inviteCode(t, x.db, ":u1")
	const email = "guess@example.com"
	if err := x.sendCode(t, email); err != nil {
		t.Fatal(err)
	}
	code := x.code(t, email)
	for i, want := range []error{
		accounts.ErrInvalidEmailCode, accounts.ErrInvalidEmailCode, accounts.ErrInvalidEmailCode,
		accounts.ErrInvalidEmailCode, accounts.ErrEmailCodeExpired,
	} {
		if _, err := x.register(t, email, invite, wrongCode(code)); !errors.Is(err, want) {
			t.Errorf("wrong code %d: %v, want %v", i+1, err, want)
		}
	}
	if _, err := x.register(t, email, invite, code); !errors.Is(err, accounts.ErrEmailCodeExpired) {
		t.Errorf("the right code after five wrong ones: %v", err)
	}
}

// backdateCodes moves a time of every mailed code back by the interval, as the clock would.
func (x site) backdateCodes(t *testing.T, column, by string) {
	t.Helper()
	if err := pgtest.Run(t.Context(), x.database.Superuser,
		"UPDATE accounts.registration_email_codes SET "+column+" = "+column+" - interval '"+by+"'"); err != nil {
		t.Fatal(err)
	}
}

// TestSendCodeRefusals: a code is sent only by a site that verifies addresses and still registers, from a node that
// sends mail; an address registered already gets the same answer as any other.
func TestSendCodeRefusals(t *testing.T) {
	t.Parallel()
	x := registrationSite(t)
	x.rules(t, "open", false)
	if err := x.sendCode(t, "a@example.com"); !errors.Is(err, accounts.ErrEmailVerificationOff) {
		t.Errorf("a site without the email check: %v", err)
	}
	x.rules(t, "closed", true)
	if err := x.sendCode(t, "a@example.com"); !errors.Is(err, accounts.ErrRegistrationClosed) {
		t.Errorf("a closed site: %v", err)
	}
	x.rules(t, "open", true)
	if err := x.sendCode(t, x.email); err != nil {
		t.Errorf("a registered address: %v", err)
	}
	if err := x.sendCode(t, "not an address"); !errors.Is(err, accounts.ErrBadEmail) {
		t.Errorf("a malformed address: %v", err)
	}
	mailless := newTestSite(t)
	mailless.rules(t, "open", true)
	if err := mailless.sendCode(t, "a@example.com"); !errors.Is(err, accounts.ErrMailDisabled) {
		t.Errorf("a node without mail: %v", err)
	}
}

// TestExpiredEmailCodesArePurged: the cleanup removes the codes past their ten minutes and keeps the rest.
func TestExpiredEmailCodesArePurged(t *testing.T) {
	t.Parallel()
	x := registrationSite(t)
	x.rules(t, "open", true)
	for _, email := range []string{"old@example.com", "new@example.com"} {
		if err := x.sendCode(t, email); err != nil {
			t.Fatal(err)
		}
	}
	if err := pgtest.Run(t.Context(), x.database.Superuser,
		"UPDATE accounts.registration_email_codes SET expires_at = now() - interval '1 second' WHERE email_hash = sha256('old@example.com')"); err != nil {
		t.Fatal(err)
	}
	if err := x.registration.PurgeRegistrations(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := count(t, x.db, "SELECT count(*) FROM accounts.registration_email_codes"); n != 1 {
		t.Errorf("codes left = %d, want 1", n)
	}
}

// TestRegistrationSpendsTheIPBudget: the IP's registrations are the bucket sign-in spends.
func TestRegistrationSpendsTheIPBudget(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	x.rules(t, "open", false, "UPDATE accounts.site_settings SET ip_attempt_burst = 1 WHERE site_id = :s1")
	ip := netip.MustParseAddr("198.51.100.9")
	r := accounts.RegisterRequest{Host: console, Email: "c@example.com", Password: password, ClientIP: ip}
	if _, err := x.s.Register(t.Context(), r); err != nil {
		t.Fatal(err)
	}
	r.Email = "d@example.com"
	if _, err := x.s.Register(t.Context(), r); !errors.Is(err, accounts.ErrTooManyAttempts) {
		t.Fatalf("the IP's second registration: %v", err)
	}
}
