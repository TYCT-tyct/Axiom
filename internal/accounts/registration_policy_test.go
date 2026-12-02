package accounts_test

import (
	"errors"
	"strconv"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/accounts"
	"axiom/internal/platform/kv"
	"axiom/internal/platform/kv/kvtest"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// TestRegistrationRefusals: registration needs a console domain, a password of 12 characters or more, and an email not
// yet registered on the site; a disabled user's invite code is no code.
func TestRegistrationRefusals(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	code := inviteCode(t, x.db, ":u1")
	for name, c := range map[string]struct {
		r    accounts.RegisterRequest
		want error
	}{
		"a short password": {accounts.RegisterRequest{
			Host: console, InviteCode: code, Email: "new@example.com", Password: "short", ClientIP: client,
		}, accounts.ErrWeakPassword},
		"an email registered": {accounts.RegisterRequest{
			Host: console, InviteCode: code, Email: " SOMEONE@example.com", Password: password, ClientIP: client,
		}, accounts.ErrEmailTaken},
		"the admin domain": {accounts.RegisterRequest{
			Host: admin, InviteCode: code, Email: "new@example.com", Password: password, ClientIP: client,
		}, accounts.ErrUnknownHost},
	} {
		if _, err := x.s.Register(t.Context(), c.r); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
	}
	if err := pgtest.Run(t.Context(), x.database.Superuser, ids.Replace("UPDATE accounts.users SET status = 'disabled' WHERE id = :u1")); err != nil {
		t.Fatal(err)
	}
	if _, err := x.s.Register(t.Context(), accounts.RegisterRequest{Host: console, InviteCode: code, Email: "new@example.com", Password: password, ClientIP: client}); !errors.Is(err, accounts.ErrInvalidInvite) {
		t.Errorf("a disabled inviter: %v", err)
	}
}

// TestRegistrationDomainPolicy: an allow list is the whole set, a deny entry covers its subdomains and wins, and the
// lists hold in every mode, before any hash.
func TestRegistrationDomainPolicy(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	invite := inviteCode(t, x.db, ":u1")
	for _, mode := range []string{"open", "invite"} {
		x.rules(t, mode, false, `UPDATE accounts.site_settings SET registration_domain_allow = '{example.com}',
			registration_domain_deny = '{bad.example.com}' WHERE site_id = :s1`)
		for name, c := range map[string]struct {
			email string
			want  error
		}{
			"the allowed domain":           {"one-" + mode + "@example.com", nil},
			"a subdomain of the allowed":   {"two-" + mode + "@sub.example.com", nil},
			"a suffix that is not a label": {"three@badexample.com", accounts.ErrEmailDomainNotAllowed},
			"a denied subdomain":           {"four@bad.example.com", accounts.ErrEmailDomainNotAllowed},
			"another domain":               {"five@other.com", accounts.ErrEmailDomainNotAllowed},
		} {
			if _, err := x.register(t, c.email, invite, ""); !errors.Is(err, c.want) {
				t.Errorf("%s, %s: %v, want %v", mode, name, err, c.want)
			}
		}
	}
}

// TestRegistrationHumanCheck: the proof is bound to the site and the normalized address. It is asked of the request
// that starts the registration: an open registration's where the site sends no code, the code's where it does; an
// invite-only registration without a code is gated by its invite.
func TestRegistrationHumanCheck(t *testing.T) {
	t.Parallel()
	x := registrationSite(t)
	on := "UPDATE accounts.site_settings SET registration_human_check = true WHERE site_id = :s1"
	x.rules(t, "open", false, on)
	register := func(email, proof string) error {
		_, err := x.s.Register(t.Context(), accounts.RegisterRequest{Host: console, Email: email, Password: password, HumanCheck: proof, ClientIP: client})
		return err
	}
	if err := register("one@example.com", ""); !errors.Is(err, accounts.ErrHumanCheck) {
		t.Fatalf("an empty proof: %v", err)
	}
	other := accounts.ProofNonceNotFor(accounts.SiteID(s1), "two@example.com", "one@example.com", openBits)
	if err := register("one@example.com", other); !errors.Is(err, accounts.ErrHumanCheck) {
		t.Fatalf("another address's proof: %v", err)
	}
	if err := register("One@Example.com", accounts.ProofNonce(accounts.SiteID(s1), "one@example.com", openBits)); err != nil {
		t.Fatalf("the solved proof: %v", err)
	}
	x.rules(t, "invite", false, on)
	if _, err := x.register(t, "invited@example.com", inviteCode(t, x.db, ":u1"), ""); err != nil {
		t.Fatalf("an invite-only registration: %v", err)
	}
	x.rules(t, "open", true, on)
	send := func(proof string) error {
		return x.s.SendRegistrationCode(t.Context(), accounts.SendCodeRequest{Host: console, Email: "three@example.com", HumanCheck: proof, ClientIP: client})
	}
	if err := send(""); !errors.Is(err, accounts.ErrHumanCheck) {
		t.Fatalf("a code without a proof: %v", err)
	}
	if err := send(accounts.ProofNonce(accounts.SiteID(s1), "three@example.com", openBits)); err != nil {
		t.Fatalf("a code with the proof: %v", err)
	}
	if _, err := x.register(t, "three@example.com", "", x.code(t, "three@example.com")); err != nil {
		t.Fatalf("the code's registration needs no proof again: %v", err)
	}
}

// TestRegistrationDomainLimit: one domain's burst and hourly refill hold in the node's buckets.
func TestRegistrationDomainLimit(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	x.rules(t, "open", false, "UPDATE accounts.site_settings SET registration_domain_burst = 1, registration_domain_per_hour = 1 WHERE site_id = :s1")
	if _, err := x.register(t, "a@example.com", "", ""); err != nil {
		t.Fatalf("first registration: %v", err)
	}
	if _, err := x.register(t, "b@example.com", "", ""); !errors.Is(err, accounts.ErrTooManyAttempts) {
		t.Fatalf("the domain's second registration: %v", err)
	}
	x.clock.Advance(time.Hour)
	if err := x.s.Reload(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := x.register(t, "b@example.com", "", ""); err != nil {
		t.Fatalf("after the domain refilled: %v", err)
	}
}

// TestRegistrationUsesTheSharedDomainBucket: the domain's attempt is spent in the shared store when the node has one,
// with the same key the other nodes would use.
func TestRegistrationUsesTheSharedDomainBucket(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	x.rules(t, "open", false, "UPDATE accounts.site_settings SET registration_domain_burst = 1, registration_domain_per_hour = 1 WHERE site_id = :s1")
	namespace := kvtest.Namespace()
	s := cachedNode(t, x.db, kvtest.New(t).OpenIn(t, namespace, kv.Deps{Now: clientClock(x.clock)}), x.clock.Now)
	if err := s.Reload(t.Context()); err != nil {
		t.Fatal(err)
	}
	x.s = s
	if _, err := x.register(t, "shared@example.com", "", ""); err != nil {
		t.Fatalf("first registration: %v", err)
	}
	if key := s.SharedKeyForTest(accounts.SiteID(s1), "signup_domain", "example.com"); key == "" {
		t.Fatal("the shared key is empty")
	}
	if _, err := x.register(t, "shared2@example.com", "", ""); !errors.Is(err, accounts.ErrTooManyAttempts) {
		t.Fatalf("the shared bucket did not hold: %v", err)
	}
}

// readRegistrationPolicy reads s1's policy in a read transaction.
func readRegistrationPolicy(t *testing.T, o settingsOf) accounts.RegistrationPolicy {
	t.Helper()
	var p accounts.RegistrationPolicy
	if err := o.db.ReadTx(t.Context(), platform, func(tx pg.Tx) (err error) {
		p, err = o.s.SiteRegistration(t.Context(), tx, accounts.SiteID(s1))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return p
}

// TestSiteRegistrationPolicy: the policy reads with code defaults (a new site registers openly, without a code by
// mail), writes normalized domain lists, and audits one change; a hundred long domains fit an audit entry.
func TestSiteRegistrationPolicy(t *testing.T) {
	t.Parallel()
	o := newSettingsOf(t)
	want := accounts.DefaultRegistrationPolicy()
	if want.Mode != "open" || want.EmailVerification {
		t.Fatalf("the defaults: %+v", want)
	}
	want.Mode = "invite"
	if diff := cmp.Diff(want, readRegistrationPolicy(t, o)); diff != "" {
		t.Fatalf("the defaults and the site's mode (-want +got):\n%s", diff)
	}
	set := accounts.RegistrationPolicy{
		Mode: "open", HumanCheck: true, HumanCheckBits: 20, DomainBurst: 7, DomainPerHour: 70,
		DomainAllow: []string{" Example.COM ", "example.com"}, DomainDeny: []string{"Bad.Example.COM"},
	}
	if err := o.db.Tx(t.Context(), platform, func(tx pg.Tx) error {
		return o.s.SetSiteRegistration(t.Context(), tx, operatorActor, accounts.SiteID(s1), set, false, "because")
	}); err != nil {
		t.Fatal(err)
	}
	want = accounts.RegistrationPolicy{
		Mode: "open", HumanCheck: true, HumanCheckBits: 20, DomainBurst: 7, DomainPerHour: 70,
		DomainAllow: []string{"example.com"}, DomainDeny: []string{"bad.example.com"},
	}
	if diff := cmp.Diff(want, readRegistrationPolicy(t, o)); diff != "" {
		t.Fatalf("stored policy (-want +got):\n%s", diff)
	}
	if n := count(t, o.db, "SELECT count(*) FROM platform.audit_log WHERE action = 'site_registration.update'"); n != 1 {
		t.Fatalf("audit entries = %d, want 1", n)
	}
	big := accounts.DefaultRegistrationPolicy()
	for i := range 100 {
		big.DomainAllow = append(big.DomainAllow, "d"+strconv.Itoa(i)+".example.com")
	}
	if err := o.db.Tx(t.Context(), platform, func(tx pg.Tx) error {
		return o.s.SetSiteRegistration(t.Context(), tx, operatorActor, accounts.SiteID(s1), big, false, "large enough to exceed an audit entry if copied")
	}); err != nil {
		t.Fatalf("a policy with 100 domains: %v", err)
	}
	if n := count(t, o.db, "SELECT count(*) FROM platform.audit_log WHERE action = 'site_registration.update'"); n != 2 {
		t.Fatalf("audit entries after the large policy = %d, want 2", n)
	}
}

// TestEmailVerificationNeedsMail: the email check turns on only at a node that sends mail; one already on stays on
// while the other values change, even after the node stopped sending.
func TestEmailVerificationNeedsMail(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	verify := accounts.DefaultRegistrationPolicy()
	verify.EmailVerification = true
	set := func(p accounts.RegistrationPolicy) error {
		return x.db.Tx(t.Context(), platform, func(tx pg.Tx) error {
			return x.s.SetSiteRegistration(t.Context(), tx, operatorActor, accounts.SiteID(s1), p, false, "because")
		})
	}
	if err := set(verify); !errors.Is(err, accounts.ErrEmailVerificationNeedsMail) {
		t.Fatalf("turning it on without mail: %v", err)
	}
	x.s.UseRegistration(registrationFor(t, x))
	if err := set(verify); err != nil {
		t.Fatalf("turning it on with mail: %v", err)
	}
	x.s.UseRegistration(nil)
	verify.DomainBurst = 9
	if err := set(verify); err != nil {
		t.Fatalf("saving with it on after mail went away: %v", err)
	}
}

// TestSiteRegistrationPolicyRefusals: every value outside its bounds is refused by name.
func TestSiteRegistrationPolicyRefusals(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		change func(*accounts.RegistrationPolicy)
		field  string
	}{
		"mode":     {func(p *accounts.RegistrationPolicy) { p.Mode = "sometimes" }, "registration_mode"},
		"bits":     {func(p *accounts.RegistrationPolicy) { p.HumanCheckBits = 11 }, "registration_human_check_bits"},
		"burst":    {func(p *accounts.RegistrationPolicy) { p.DomainBurst = 0 }, "registration_domain_burst"},
		"per hour": {func(p *accounts.RegistrationPolicy) { p.DomainPerHour = 100_001 }, "registration_domain_per_hour"},
		"allow":    {func(p *accounts.RegistrationPolicy) { p.DomainAllow = []string{"-bad.example.com"} }, "registration_domain_allow"},
		"deny":     {func(p *accounts.RegistrationPolicy) { p.DomainDeny = []string{"not a domain"} }, "registration_domain_deny"},
		"too many": {func(p *accounts.RegistrationPolicy) { p.DomainAllow = make([]string, 101) }, "registration_domain_allow"},
	} {
		p := accounts.DefaultRegistrationPolicy()
		c.change(&p)
		if err := p.Check(); !refuses(err, c.field) {
			t.Errorf("%s: %v, want a refusal of %q", name, err, c.field)
		}
	}
}
