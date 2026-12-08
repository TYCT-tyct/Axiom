package accounts_test

import (
	"errors"
	"testing"
	"time"
	"uuid"

	"axiom/internal/accounts"
	"axiom/internal/platform/pg"
)

// rateFixture is a signed-in user, and what the key-rate tests do to the allowances: an administrator's on the account
// and on a key, and the user's on a key.
type rateFixture struct {
	t *testing.T
	site
	p accounts.Principal
}

func newRateFixture(t *testing.T) rateFixture {
	t.Helper()
	x := newTestSite(t)
	return rateFixture{t, x, x.signedIn(t)}
}

func (f rateFixture) setRate(target string, id uuid.UUID, requests *int32) {
	f.t.Helper()
	if err := f.db.Tx(f.t.Context(), platform, func(tx pg.Tx) error {
		return f.s.SetRateLimit(f.t.Context(), tx, system, target, id, requests, "test")
	}); err != nil {
		f.t.Fatal(err)
	}
}

func (f rateFixture) set(id accounts.KeyID, requests *int32) error {
	return f.db.Tx(f.t.Context(), accountScope(f.p), func(tx pg.Tx) error {
		_, err := f.s.SetKeyRate(f.t.Context(), tx, system, id, requests)
		return err
	})
}

func (f rateFixture) read(id accounts.KeyID) (key accounts.Key) {
	f.t.Helper()
	f.inAccount(f.t, f.p, func(tx pg.Tx) (err error) {
		key, err = f.s.GetKey(f.t.Context(), tx, id)
		return err
	})
	return key
}

func (f rateFixture) managementKey() (id accounts.KeyID) {
	f.inAccount(f.t, f.p, func(tx pg.Tx) error {
		created, err := f.s.CreateKey(f.t.Context(), tx, system, accounts.KeyRequest{
			Kind: accounts.ManagementKey, Site: accounts.SiteID(s1), Account: f.p.AccountID(), CreatedBy: f.p.UserID(),
			ExpiresAt: new(time.Now().Add(time.Hour)), Name: "manager",
		})
		id = created.ID
		return err
	})
	return id
}

// rateStep is one change of allowances and the user's request after it, with what the key shows afterwards.
type rateStep struct {
	name    string
	account *int32 // the account's own allowance from this step on; nil leaves it as it is
	admin   *int32 // an administrator's allowance for the key from this step on
	id      accounts.KeyID
	ask     *int32
	refused bool
	own     *int32 // the key's own allowance afterwards
	limit   int    // what the key may make afterwards, 0 for no limit
}

// check applies the step and compares the key with what it expects.
func (f rateFixture) check(key accounts.KeyID, step rateStep) {
	f.t.Helper()
	if step.account != nil {
		f.setRate("account", uuid.UUID(f.p.AccountID()), step.account)
	}
	if step.admin != nil {
		f.setRate("key", uuid.UUID(step.id), step.admin)
	}
	err := f.set(step.id, step.ask)
	var refusal *accounts.KeyRateError
	if refused := errors.As(err, &refusal); refused != step.refused || err != nil && !refused {
		f.t.Errorf("%s: %v, refused %v", step.name, err, step.refused)
	}
	got := f.read(step.id)
	if (got.RateRequests == nil) != (step.own == nil) || got.RateRequests != nil && *got.RateRequests != *step.own {
		f.t.Errorf("%s: the key's own allowance is %v, want %v", step.name, got.RateRequests, step.own)
	}
	if step.id == key && got.EffectiveRate() != step.limit {
		f.t.Errorf("%s: the key may make %d, want %d", step.name, got.EffectiveRate(), step.limit)
	}
}

// TestKeyRateIsNeverLooserThanTheAccounts: a user sets a key's request allowance to inherit or to a number no higher
// than the account's effective one; unlimited is allowed only under an unlimited account; a management key has none;
// a refusal leaves the key as it was; what an administrator set looser is accepted back unchanged, not widened.
func TestKeyRateIsNeverLooserThanTheAccounts(t *testing.T) {
	t.Parallel()
	f := newRateFixture(t)
	key, manager := f.makeKey(t, f.p, accounts.KeySettings{Name: "call"}), f.managementKey()
	site := int32(accounts.DefaultRateRequests) // the account's allowance until it sets one

	steps := []rateStep{
		{name: "inherit", id: key, ask: nil, own: nil, limit: int(site)},
		{name: "tighten", id: key, ask: new(int32(100)), own: new(int32(100)), limit: 100},
		{name: "as high as the account", id: key, ask: &site, own: &site, limit: int(site)},
		{name: "one more than the account", id: key, ask: new(site + 1), refused: true, own: &site, limit: int(site)},
		{name: "unlimited under a limited account", id: key, ask: new(int32(0)), refused: true, own: &site, limit: int(site)},
		{name: "outside the table's bounds", id: key, ask: new(int32(-1)), refused: true, own: &site, limit: int(site)},
		{name: "back to inherit", id: key, ask: nil, own: nil, limit: int(site)},
		{name: "a tightened account", account: new(int32(50)), id: key, ask: new(int32(51)), refused: true, own: nil, limit: 50},
		{name: "as high as the tightened account", id: key, ask: new(int32(50)), own: new(int32(50)), limit: 50},
		{name: "an unlimited account", account: new(int32(0)), id: key, ask: new(int32(1_000_000)), own: new(int32(1_000_000)), limit: 1_000_000},
		{name: "unlimited under it", id: key, ask: new(int32(0)), own: new(int32(0)), limit: 0},
		{name: "a looser setting of an administrator's is accepted back", account: new(int32(60)), admin: new(int32(10_000)), id: key, ask: new(int32(10_000)), own: new(int32(10_000)), limit: 60},
		{name: "but not widened", id: key, ask: new(int32(10_001)), refused: true, own: new(int32(10_000)), limit: 60},
		{name: "and tightened", id: key, ask: new(int32(5)), own: new(int32(5)), limit: 5},
		{name: "a management key has none", id: manager, ask: new(int32(1)), refused: true, own: nil, limit: 0},
		{name: "a management key may ask for none", id: manager, ask: nil, own: nil, limit: 0},
	}
	for _, step := range steps {
		f.check(key, step)
	}
}

// TestNewKeyRateIsCheckedLikeAChangedOne: a key made with an allowance over the account's is refused and not made.
func TestNewKeyRateIsCheckedLikeAChangedOne(t *testing.T) {
	t.Parallel()
	f := newRateFixture(t)
	f.setRate("account", uuid.UUID(f.p.AccountID()), new(int32(30)))
	create := func(rate *int32) (created accounts.CreatedKey, err error) {
		err = f.db.Tx(t.Context(), accountScope(f.p), func(tx pg.Tx) (err error) {
			created, err = f.s.CreateKey(t.Context(), tx, system, accounts.KeyRequest{
				Site: accounts.SiteID(s1), Account: f.p.AccountID(), CreatedBy: f.p.UserID(), Name: "new", RateRequests: rate,
			})
			return err
		})
		return created, err
	}
	var refusal *accounts.KeyRateError
	if _, err := create(new(int32(31))); !errors.As(err, &refusal) {
		t.Fatalf("a new key over the account's allowance: %v", err)
	}
	if held := texts(t, f.db, platform, "SELECT count(*)::text FROM accounts.api_keys WHERE name = 'new'")[0]; held != "0" {
		t.Fatalf("the refused key was made: %s", held)
	}
	created, err := create(new(int32(30)))
	if err != nil {
		t.Fatal(err)
	}
	if got := f.read(created.ID); got.RateRequests == nil || *got.RateRequests != 30 || got.AccountRate != 30 {
		t.Fatalf("the new key shows %v of the account's %d", got.RateRequests, got.AccountRate)
	}
}

// TestKeyRateIsAudited: a change is recorded with its before and after, and asking for what the key has records nothing.
func TestKeyRateIsAudited(t *testing.T) {
	t.Parallel()
	f := newRateFixture(t)
	key := f.makeKey(t, f.p, accounts.KeySettings{Name: "call"})
	const entries = `SELECT detail::text FROM platform.audit_log WHERE action = 'api_key.update' ORDER BY id`
	before := len(texts(t, f.db, platform, entries))
	for range 2 { // the second asks for what the key has
		if err := f.set(key, new(int32(7))); err != nil {
			t.Fatal(err)
		}
	}
	got := texts(t, f.db, platform, entries)
	if len(got) != before+1 {
		t.Fatalf("%d entries, want 1", len(got)-before)
	}
	if want := `{"after": {"rate_requests": 7}, "before": {"rate_requests": null}, "changed": ["rate_requests"], "target_name": "call"}`; got[before] != want {
		t.Errorf("entry %s, want %s", got[before], want)
	}
}
