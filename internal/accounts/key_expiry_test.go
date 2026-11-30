package accounts_test

import (
	"errors"
	"testing"
	"time"
	"uuid"

	"axiom/internal/accounts"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// expiryFixture is a site with a signed-in user, and what the expiry tests do with a key as that user.
type expiryFixture struct {
	t *testing.T
	site
	p accounts.Principal
}

func newExpiryFixture(t *testing.T) expiryFixture {
	t.Helper()
	x := newTestSite(t)
	return expiryFixture{t, x, x.signedIn(t)}
}

// in is a time d from the test site's clock, as the column keeps it.
func (f expiryFixture) in(d time.Duration) *time.Time {
	return new(f.clock.Now().UTC().Add(d).Truncate(time.Microsecond))
}

func (f expiryFixture) set(id accounts.KeyID, expires *time.Time) (key accounts.Key, err error) {
	err = f.db.Tx(f.t.Context(), accountScope(f.p), func(tx pg.Tx) (err error) {
		key, err = f.s.SetKeyExpiry(f.t.Context(), tx, system, id, expires)
		return err
	})
	return key, err
}

func (f expiryFixture) stored(id accounts.KeyID) string {
	return texts(f.t, f.db, platform, "SELECT coalesce(expires_at::text, 'none') FROM accounts.api_keys WHERE id = '"+uuid.UUID(id).String()+"'")[0]
}

func (f expiryFixture) audits() string {
	return texts(f.t, f.db, platform, "SELECT count(*)::text FROM platform.audit_log WHERE action = 'api_key.expiry'")[0]
}

func (f expiryFixture) managementKey() (id accounts.KeyID) {
	f.inAccount(f.t, f.p, func(tx pg.Tx) error {
		created, err := f.s.CreateKey(f.t.Context(), tx, system, accounts.KeyRequest{
			Kind: accounts.ManagementKey, Site: accounts.SiteID(s1), Account: f.p.AccountID(), CreatedBy: f.p.UserID(),
			ExpiresAt: f.in(time.Hour), Name: "manager",
		})
		id = created.ID
		return err
	})
	return id
}

// checkChanged: the key as returned and as stored holds the expiry that was set, or none.
func (f expiryFixture) checkChanged(name string, key accounts.Key, want *time.Time) {
	f.t.Helper()
	if (want == nil) != (key.ExpiresAt == nil) || want != nil && !key.ExpiresAt.Equal(*want) {
		f.t.Errorf("%s: the key shows %v, want %v", name, key.ExpiresAt, want)
	}
	if stored := f.stored(key.ID); (want == nil) != (stored == "none") {
		f.t.Errorf("%s: stored %s for %v", name, stored, want)
	}
}

// TestSetKeyExpiry: an expiry can be set, moved and cleared on a call key; a past one is refused, and a refusal leaves
// the key's expiry as it was; a management key keeps one.
func TestSetKeyExpiry(t *testing.T) {
	t.Parallel()
	f := newExpiryFixture(t)
	call := f.makeKey(t, f.p, accounts.KeySettings{Name: "call"})
	manager := f.managementKey()
	soon, later := f.in(time.Hour), f.in(48*time.Hour)

	changed := 0
	for _, step := range []struct {
		name    string
		id      accounts.KeyID
		expires *time.Time
		want    error
	}{
		{"set on a key that never expires", call, soon, nil},
		{"move it later", call, later, nil},
		{"move it earlier", call, soon, nil},
		{"clear it", call, nil, nil},
		{"a past time is refused", call, f.in(-time.Minute), accounts.ErrKeyExpiryPast},
		{"the service's now is past", call, f.in(0), accounts.ErrKeyExpiryPast},
		{"a management key moves its expiry", manager, later, nil},
		{"a management key cannot clear it", manager, nil, accounts.ErrKeyExpiryRequired},
		{"a management key cannot take a past one", manager, f.in(-time.Hour), accounts.ErrKeyExpiryPast},
	} {
		before := f.stored(step.id)
		key, err := f.set(step.id, step.expires)
		if !errors.Is(err, step.want) {
			t.Errorf("%s: %v, want %v", step.name, err, step.want)
			continue
		}
		if step.want != nil {
			if after := f.stored(step.id); after != before {
				t.Errorf("%s: refused, but the expiry went from %s to %s", step.name, before, after)
			}
			continue
		}
		changed++
		f.checkChanged(step.name, key, step.expires)
	}
	if got := f.audits(); got != "5" || changed != 5 {
		t.Errorf("%s audit entries for %d changes, want 5 of each", got, changed)
	}
}

// TestSetKeyExpiryOfExpiredKey: the expiry a key already has passes untouched even when it is past, so an expired key
// can be renamed without being given a new date; and the key is usable again once its expiry moves on.
func TestSetKeyExpiryOfExpiredKey(t *testing.T) {
	t.Parallel()
	f := newExpiryFixture(t)
	call := f.makeKey(t, f.p, accounts.KeySettings{Name: "call"})
	if err := pgtest.Run(t.Context(), f.database.Superuser, `UPDATE accounts.api_keys SET expires_at = now() - interval '1 minute' WHERE id = '`+uuid.UUID(call).String()+`'`); err != nil {
		t.Fatal(err)
	}
	var expired accounts.Key
	f.inAccount(t, f.p, func(tx pg.Tx) (err error) {
		expired, err = f.s.GetKey(t.Context(), tx, call)
		return err
	})
	if _, err := f.set(call, expired.ExpiresAt); err != nil {
		t.Errorf("the expiry it already has: %v", err)
	}
	if got := f.audits(); got != "0" {
		t.Errorf("a change to the same value was audited: %s entries", got)
	}
	active := func() int {
		var keys []accounts.Key
		f.inAccount(t, f.p, func(tx pg.Tx) (err error) {
			keys, _, err = f.s.ListKeys(t.Context(), tx, f.p.AccountID(), accounts.KeyQuery{Limit: 10, Status: accounts.KeyStatusActive})
			return err
		})
		return len(keys)
	}
	if got := active(); got != 0 {
		t.Errorf("%d active keys while it is expired", got)
	}
	if _, err := f.set(call, f.in(48*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := active(); got != 1 {
		t.Errorf("%d active keys after extending, want 1", got)
	}
}

// TestSetKeyExpiryOfAnotherAccount: another account's key is not found.
func TestSetKeyExpiryOfAnotherAccount(t *testing.T) {
	t.Parallel()
	f := newExpiryFixture(t)
	f.inAccount(t, f.p, func(tx pg.Tx) error {
		if _, err := f.s.SetKeyExpiry(t.Context(), tx, system, accounts.KeyID(k1), f.in(time.Hour)); !errors.Is(err, accounts.ErrKeyNotFound) {
			t.Errorf("another account's key: %v", err)
		}
		return nil
	})
}
