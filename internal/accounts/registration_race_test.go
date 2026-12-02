package accounts_test

import (
	"errors"
	"testing"

	"axiom/internal/accounts"
	"axiom/internal/platform/pg"
)

// held runs change in a transaction of its own and keeps it open, its locks held, until the returned release is
// called; release waits for the commit and reports its error.
func held(t *testing.T, db *pg.DB, change func(tx pg.Tx) error) (release func() error) {
	t.Helper()
	ready, commit, done := make(chan error, 1), make(chan struct{}), make(chan error, 1)
	go func() {
		done <- db.Tx(t.Context(), platform, func(tx pg.Tx) error {
			err := change(tx)
			ready <- err
			if err != nil {
				return err
			}
			<-commit
			return nil
		})
	}()
	if err := <-ready; err != nil {
		t.Fatal(err)
	}
	return func() error {
		close(commit)
		return <-done
	}
}

// TestRegistrationObeysThePolicyCommittedWhileItWaits: an operator turns an invite-only site without email codes into
// an open one that needs them while a registration that started under the old policy waits for the site row. The
// registration is held to the new policy, read whole after the lock: it brings no code, so it is refused, rather than
// passing on the old email check and the new mode's freedom from invite codes.
func TestRegistrationObeysThePolicyCommittedWhileItWaits(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	x.rules(t, "invite", false)
	invite := inviteCode(t, x.db, ":u1")
	release := held(t, x.db, func(tx pg.Tx) error {
		for _, statement := range []string{
			"SELECT 1 FROM accounts.sites WHERE id = $1 FOR UPDATE",
			"UPDATE accounts.site_settings SET registration_email_verification = true WHERE site_id = $1",
			"UPDATE accounts.sites SET registration = 'open' WHERE id = $1",
		} {
			if _, err := tx.Exec(t.Context(), statement, s1); err != nil {
				return err
			}
		}
		return nil
	})
	result := make(chan error, 1)
	go func() {
		_, err := x.register(t, "late@example.com", invite, "")
		result <- err
	}()
	waitLockedOrReached(t, x.db, make(chan struct{}))
	if err := release(); err != nil {
		t.Fatal(err)
	}
	if err := <-result; !errors.Is(err, accounts.ErrEmailCodeExpired) {
		t.Errorf("a registration without a code under a policy that needs one: %v", err)
	}
	if n := count(t, x.db, "SELECT count(*) FROM accounts.users WHERE email = 'late@example.com'"); n != 0 {
		t.Errorf("users made = %d, want none", n)
	}
}

// TestOmittedEmailCheckKeepsAChangeCommittedMeanwhile: of two policy writes to one site, the one that turns the email
// check on commits while the other, which leaves the check out, waits for the site; the second keeps the check as the
// first left it.
func TestOmittedEmailCheckKeepsAChangeCommittedMeanwhile(t *testing.T) {
	t.Parallel()
	x := registrationSite(t)
	set := func(tx pg.Tx, p accounts.RegistrationPolicy, keep bool) error {
		return x.s.SetSiteRegistration(t.Context(), tx, operatorActor, accounts.SiteID(s1), p, keep, "because")
	}
	on := accounts.DefaultRegistrationPolicy()
	on.EmailVerification = true
	release := held(t, x.db, func(tx pg.Tx) error { return set(tx, on, false) })
	result := make(chan error, 1)
	go func() {
		other := accounts.DefaultRegistrationPolicy()
		other.DomainBurst = 9
		result <- x.db.Tx(t.Context(), platform, func(tx pg.Tx) error { return set(tx, other, true) })
	}()
	waitLockedOrReached(t, x.db, make(chan struct{}))
	if err := release(); err != nil {
		t.Fatal(err)
	}
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	got := readRegistrationPolicy(t, settingsOf{t, x.db, x.s})
	if !got.EmailVerification || got.DomainBurst != 9 {
		t.Errorf("the policy after both writes: %+v, want the email check on and the burst 9", got)
	}
}
