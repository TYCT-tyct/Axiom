package routing_test

import (
	"errors"
	"testing"
	"time"
	"uuid"

	"axiom/internal/platform/pg"
	"axiom/internal/routing"
)

// TestFailoverIsStoredAtAVersion: an account reads the default until it sets one; every change names the version it
// read, so of two writers that read the same one the second is refused; writing what is there keeps the version; an
// account sees only its own, and the snapshot's reading sees every account's.
func TestFailoverIsStoredAtAVersion(t *testing.T) {
	t.Parallel()
	m := newManager(t)
	d, actor := m.presetDB, m.actor
	site, account := routing.SiteID(d.site), routing.AccountID(d.account)
	set := func(f routing.Failover, version int64) (routing.StoredFailover, error) {
		var out routing.StoredFailover
		err := d.db.Tx(t.Context(), pg.AccountScopeIn(d.site, d.account), func(tx pg.Tx) (err error) {
			out, err = routing.SetFailover(t.Context(), tx, actor, site, account, f, version, "")
			return err
		})
		return out, err
	}
	read := func(scope pg.Scope, a uuid.UUID) routing.StoredFailover {
		var out routing.StoredFailover
		noErr(t, "read", d.db.ReadTx(t.Context(), scope, func(tx pg.Tx) (err error) {
			out, err = routing.ReadFailover(t.Context(), tx, routing.AccountID(a))
			return err
		}))
		return out
	}

	if got := read(pg.AccountScope(d.account), d.account); got != (routing.StoredFailover{}) {
		t.Fatalf("an account that never set it reads %+v", got)
	}
	off := routing.Failover{Off: true, Timeout: 5 * time.Second}
	steps := []struct {
		name    string
		f       routing.Failover
		version int64
		want    int64 // the version after, 0 when refused as stale
	}{
		{"the first setting", off, 0, 1},
		{"a second first setting, from the same read", routing.Failover{}, 0, 0},
		{"the same again", off, 1, 1},
		{"a change", routing.Failover{Timeout: 15 * time.Second}, 1, 2},
		{"a change from an old read", routing.Failover{}, 1, 0},
		{"back to the default timeout", routing.Failover{}, 2, 3},
	}
	for _, s := range steps {
		got, err := set(s.f, s.version)
		switch {
		case s.want == 0 && !errors.Is(err, routing.ErrPresetStale):
			t.Fatalf("%s: %+v, %v; want stale", s.name, got, err)
		case s.want != 0 && (err != nil || got.Version != s.want || got.Failover != s.f):
			t.Fatalf("%s: %+v, %v; want %+v at %d", s.name, got, err, s.f, s.want)
		}
	}
	if got := read(pg.AccountScope(d.account), d.account); got.Version != 3 || got.Failover != (routing.Failover{}) {
		t.Fatalf("the account reads %+v", got)
	}
	if _, err := set(routing.Failover{Timeout: 1500 * time.Millisecond}, 3); !errors.Is(err, routing.ErrFailoverTimeout) {
		t.Fatalf("a timeout of 1.5s: %v", err)
	}
	// Another account's scope sees no row, so it reads the default; the snapshot reads every account's.
	if got := read(pg.AccountScope(d.otherAcct), d.account); got != (routing.StoredFailover{}) {
		t.Fatalf("another account reads %+v", got)
	}
	var rules []routing.FailoverRule
	noErr(t, "read the rules", d.db.ReadTx(t.Context(), pg.PlatformScope(), func(tx pg.Tx) (err error) {
		rules, err = routing.FailoverRules(t.Context(), tx)
		return err
	}))
	if len(rules) != 1 || rules[0].Account != account || rules[0].Failover != (routing.Failover{}) {
		t.Fatalf("the snapshot reads %+v", rules)
	}
}
