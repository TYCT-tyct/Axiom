package accounts_test

import (
	"log/slog"
	"net/netip"
	"testing"

	"axiom/internal/accounts"
	"axiom/internal/platform/iplocationtest"
)

// TestInboxNewLocationShowsOnlyThePlace: a new-location notice is stored with the network it was told apart by, but the
// inbox the console reads gets the place that network resolves to (unknown without a database), never the network.
func TestInboxNewLocationShowsOnlyThePlace(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	signInWith(t, x, console, x.email, netip.MustParseAddr("198.51.100.4"), "curl/8.5.0")
	second := signInWith(t, x, console, x.email, netip.MustParseAddr("203.0.113.7"), "curl/8.5.0")
	p := mustPrincipal(t, x, console, second)
	places := iplocationtest.Open(t, []iplocationtest.Record{
		{Prefix: "203.0.113.0/24", Place: iplocationtest.Place{Code: "CN", Country: iplocationtest.Names{EN: "China", ZH: "中国"}, City: iplocationtest.Names{EN: "Shenzhen", ZH: "深圳"}}},
	})
	located, err := accounts.NewService(x.db, accounts.Config{Platform: platform, Hashes: hashKeys(t, 1), Keyring: keyring(t), Places: places})
	if err != nil {
		t.Fatal(err)
	}
	if err := located.Load(t.Context(), slog.New(slog.DiscardHandler)); err != nil {
		t.Fatal(err)
	}
	for name, tc := range map[string]struct {
		s      *accounts.Service
		zh, en string
	}{
		"with a database": {located, "深圳", "Shenzhen"},
		"without one":     {x.s, "未知", "Unknown"},
	} {
		rows, _, err := tc.s.Inbox(t.Context(), p, accounts.InboxQuery{Limit: 10})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if len(rows) != 1 || rows[0].Kind != "new_location" {
			t.Fatalf("%s: inbox %+v, want the one new-location notice", name, rows)
		}
		if rows[0].Detail != "" || rows[0].Place.Label("zh") != tc.zh || rows[0].Place.Label("en") != tc.en {
			t.Errorf("%s: detail %q place %q / %q, want no detail and %q / %q", name, rows[0].Detail, rows[0].Place.Label("zh"), rows[0].Place.Label("en"), tc.zh, tc.en)
		}
	}
}
