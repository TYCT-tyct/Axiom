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
// read, so of two writers that read the same one the second is refused; writing what is there keeps the version.
func TestFailoverIsStoredAtAVersion(t *testing.T) {
	t.Parallel()
	m := newManager(t)
	if got := readFailover(t, m, pg.AccountScope(m.account), m.account); got != (routing.StoredFailover{}) {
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
		got, err := setFailover(t, m, s.f, s.version)
		if s.want == 0 && !errors.Is(err, routing.ErrPresetStale) ||
			s.want != 0 && (err != nil || got.Version != s.want || got.Failover != s.f) {
			t.Fatalf("%s: %+v, %v; want %+v at %d (0 is stale)", s.name, got, err, s.f, s.want)
		}
	}
	if got := readFailover(t, m, pg.AccountScope(m.account), m.account); got.Version != 3 || got.Failover != (routing.Failover{}) {
		t.Fatalf("the account reads %+v", got)
	}
	if _, err := setFailover(t, m, routing.Failover{Timeout: 1500 * time.Millisecond}, 3); !errors.Is(err, routing.ErrFailoverTimeout) {
		t.Fatalf("a timeout of 1.5s: %v", err)
	}
}

// TestFailoverIsTheAccountsOwn: another account's scope sees no row, so it reads the default; the snapshot's reading,
// in the platform scope, sees every account's.
func TestFailoverIsTheAccountsOwn(t *testing.T) {
	t.Parallel()
	m := newManager(t)
	set := routing.Failover{Off: true}
	if _, err := setFailover(t, m, set, 0); err != nil {
		t.Fatal(err)
	}
	if got := readFailover(t, m, pg.AccountScope(m.otherAcct), m.account); got != (routing.StoredFailover{}) {
		t.Fatalf("another account reads %+v", got)
	}
	var rules []routing.FailoverRule
	noErr(t, "read the rules", m.db.ReadTx(t.Context(), pg.PlatformScope(), func(tx pg.Tx) (err error) {
		rules, err = routing.FailoverRules(t.Context(), tx)
		return err
	}))
	if len(rules) != 1 || rules[0].Account != routing.AccountID(m.account) || rules[0].Failover != set {
		t.Fatalf("the snapshot reads %+v", rules)
	}
}

func setFailover(t *testing.T, m manager, f routing.Failover, version int64) (routing.StoredFailover, error) {
	t.Helper()
	var out routing.StoredFailover
	err := m.db.Tx(t.Context(), pg.AccountScopeIn(m.site, m.account), func(tx pg.Tx) (err error) {
		out, err = routing.SetFailover(t.Context(), tx, m.actor, routing.SiteID(m.site), routing.FailoverRule{Account: routing.AccountID(m.account), Failover: f}, version, "")
		return err
	})
	return out, err
}

func readFailover(t *testing.T, m manager, scope pg.Scope, account uuid.UUID) routing.StoredFailover {
	t.Helper()
	var out routing.StoredFailover
	noErr(t, "read", m.db.ReadTx(t.Context(), scope, func(tx pg.Tx) (err error) {
		out, err = routing.ReadFailover(t.Context(), tx, routing.AccountID(account))
		return err
	}))
	return out
}
