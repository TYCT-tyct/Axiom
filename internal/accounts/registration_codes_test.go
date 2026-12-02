package accounts_test

import (
	"errors"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
	"uuid"

	"axiom/internal/accounts"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// TestRegistrationCodeUses: an operator's code admits as many registrations as it allows, and none once revoked or
// expired; the users it admitted stay.
func TestRegistrationCodeUses(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	x.rules(t, "invite", false)
	twice := x.adminCode(t, accounts.NewRegistrationCode{MaxUses: new(2)})
	for i, want := range []error{nil, nil, accounts.ErrInvalidInvite} {
		if _, err := x.register(t, "twice"+itoa(i)+"@example.com", twice.Code, ""); !errors.Is(err, want) {
			t.Errorf("use %d of a two-use code: %v, want %v", i+1, err, want)
		}
	}
	revoked := x.adminCode(t, accounts.NewRegistrationCode{})
	if _, err := x.register(t, "before@example.com", revoked.Code, ""); err != nil {
		t.Fatal(err)
	}
	if err := x.db.Tx(t.Context(), platform, func(tx pg.Tx) error {
		_, err := x.s.RevokeRegistrationCode(t.Context(), tx, operatorActor, accounts.SiteID(s1), revoked.ID, "leaked")
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := x.register(t, "after@example.com", revoked.Code, ""); !errors.Is(err, accounts.ErrInvalidInvite) {
		t.Errorf("a revoked code: %v", err)
	}
	expired := x.adminCode(t, accounts.NewRegistrationCode{ExpiresAt: new(time.Now().Add(time.Hour))})
	if err := pgtest.Run(t.Context(), x.database.Superuser, ids.Replace(
		"UPDATE accounts.registration_codes SET expires_at = now() - interval '1 second' WHERE prefix = '"+expired.Prefix+"'")); err != nil {
		t.Fatal(err)
	}
	if _, err := x.register(t, "late@example.com", expired.Code, ""); !errors.Is(err, accounts.ErrInvalidInvite) {
		t.Errorf("an expired code: %v", err)
	}
	if n := count(t, x.db, "SELECT count(*) FROM accounts.users WHERE email = 'before@example.com' AND status = 'active'"); n != 1 {
		t.Errorf("the user a revoked code admitted: %d", n)
	}
}

// TestConcurrentRegistrationsTakeTheLastUseOnce: two registrations with the last use of a code meet at its row: the
// second waits for the first's lock and then finds the code used up, so the code never admits more than it allows.
// One registration is held after it locked the code; the other is let go only once it waits on the lock (or, were the
// lock missing, once it reached the same point), so the interleaving is the same on every run.
func TestConcurrentRegistrationsTakeTheLastUseOnce(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	x.rules(t, "invite", false)
	last := x.adminCode(t, accounts.NewRegistrationCode{MaxUses: new(1)})
	reached := make(chan struct{}, 2)
	release := make(chan struct{})
	x.s.HoldRegistrationCode(func() {
		reached <- struct{}{}
		<-release
	})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	start := func(email string) {
		wg.Go(func() {
			_, err := x.register(t, email, last.Code, "")
			results <- err
		})
	}
	start("first@example.com")
	<-reached
	start("second@example.com")
	waitLockedOrReached(t, x.db, reached)
	close(release)
	wg.Wait()
	close(results)
	var admitted, refused int
	for err := range results {
		switch {
		case err == nil:
			admitted++
		case errors.Is(err, accounts.ErrInvalidInvite):
			refused++
		default:
			t.Errorf("a registration failed otherwise: %v", err)
		}
	}
	if admitted != 1 || refused != 1 {
		t.Errorf("admitted %d and refused %d, want 1 and 1", admitted, refused)
	}
	if n := count(t, x.db, "SELECT uses FROM accounts.registration_codes WHERE prefix = '"+last.Prefix+"'"); n != 1 {
		t.Errorf("uses = %d, want 1", n)
	}
}

// waitLockedOrReached returns once a backend of the test's database waits on a lock, or a second registration reached
// the hold, whichever comes first.
func waitLockedOrReached(t *testing.T, db *pg.DB, reached chan struct{}) {
	t.Helper()
	for t.Context().Err() == nil {
		select {
		case <-reached:
			return
		default:
		}
		if texts(t, db, platform, "SELECT count(*)::text FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")[0] != "0" {
			return
		}
		runtime.Gosched()
	}
	t.Fatal(t.Context().Err())
}

// TestRegistrationCodesAreShownOnce: a code's text is in the answer that made it and nowhere after; only its hash and
// prefix are stored, and the list pages newest first.
func TestRegistrationCodesAreShownOnce(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	made := make([]accounts.RegistrationCode, 0, 3)
	for i := range 3 {
		made = append(made, x.adminCode(t, accounts.NewRegistrationCode{Note: "batch " + itoa(i), MaxUses: new(10)}))
	}
	if c := made[0]; len(strings.ReplaceAll(c.Code, "-", "")) != 24 || !strings.HasPrefix(c.Code, c.Prefix) {
		t.Fatalf("code %q, prefix %q", c.Code, c.Prefix)
	}
	if n := count(t, x.db, "SELECT count(*) FROM accounts.registration_codes WHERE note = 'batch 0' AND length(code_hash) = 32"); n != 1 {
		t.Fatalf("stored codes = %d", n)
	}
	first, second := x.codePages(t)
	if len(first) != 2 || len(second) != 1 || first[0].ID != made[2].ID || second[0].ID != made[0].ID {
		t.Fatalf("pages %+v %+v", first, second)
	}
	for _, c := range append(first, second...) {
		if c.Code != "" {
			t.Errorf("a listed code carries its text")
		}
	}
	if n := count(t, x.db, "SELECT count(*) FROM platform.audit_log WHERE action = 'registration_code.create'"); n != 3 {
		t.Errorf("create entries = %d, want 3", n)
	}
}

// codePages reads s1's codes two at a time: the first page, and the last, after which there is none.
func (x site) codePages(t *testing.T) (first, second []accounts.RegistrationCode) {
	t.Helper()
	if err := x.db.ReadTx(t.Context(), platform, func(tx pg.Tx) error {
		page, next, err := x.s.RegistrationCodes(t.Context(), tx, accounts.SiteID(s1), nil, 2)
		if err != nil || next == nil {
			return errors.Join(err, errors.New("no second page"))
		}
		first = page
		second, next, err = x.s.RegistrationCodes(t.Context(), tx, accounts.SiteID(s1), next, 2)
		if next != nil {
			return errors.Join(err, errors.New("a third page"))
		}
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return first, second
}

// TestRevokingARegistrationCode: revoking is audited once and answered as it is after; another site's code is not
// found.
func TestRevokingARegistrationCode(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	c := x.adminCode(t, accounts.NewRegistrationCode{})
	revoke := func(site uuid.UUID) (accounts.RegistrationCode, error) {
		var got accounts.RegistrationCode
		err := x.db.Tx(t.Context(), platform, func(tx pg.Tx) (err error) {
			got, err = x.s.RevokeRegistrationCode(t.Context(), tx, operatorActor, accounts.SiteID(site), c.ID, "leaked")
			return err
		})
		return got, err
	}
	for range 2 {
		if got, err := revoke(s1); err != nil || !got.Revoked {
			t.Fatalf("revoke: %+v, %v", got, err)
		}
	}
	if n := count(t, x.db, "SELECT count(*) FROM platform.audit_log WHERE action = 'registration_code.revoke'"); n != 1 {
		t.Errorf("revoke entries = %d, want 1", n)
	}
	if _, err := revoke(s2); !errors.Is(err, accounts.ErrNotFound) {
		t.Errorf("another site's code: %v", err)
	}
}

// TestRegistrationCodeRefusals: a value out of its bounds is refused by name.
func TestRegistrationCodeRefusals(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	for field, n := range map[string]accounts.NewRegistrationCode{
		"note":       {Note: strings.Repeat("长", 101)},
		"max_uses":   {MaxUses: new(100_001)},
		"expires_at": {ExpiresAt: new(time.Now().Add(-time.Minute))},
	} {
		err := x.db.Tx(t.Context(), platform, func(tx pg.Tx) error {
			_, err := x.s.CreateRegistrationCode(t.Context(), tx, operatorActor, accounts.SiteID(s1), n, "bad")
			return err
		})
		if !refuses(err, field) {
			t.Errorf("%s: %v", field, err)
		}
	}
}
