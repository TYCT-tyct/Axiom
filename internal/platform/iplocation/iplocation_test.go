package iplocation_test

import (
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"axiom/internal/platform/config"
	"axiom/internal/platform/iplocation"
	"axiom/internal/platform/iplocationtest"
)

type (
	names  = iplocationtest.Names
	place  = iplocationtest.Place
	record = iplocationtest.Record
)

func nm(en, zh string) names { return names{EN: en, ZH: zh} }

func rec(prefix string, p place) record { return record{Prefix: prefix, Place: p} }

// fixture maps the documentation ranges, which stand in for the public addresses a real database maps.
func fixture(t *testing.T) *iplocation.Resolver {
	t.Helper()
	return iplocationtest.Open(t, []record{
		rec("203.0.113.0/24", place{Code: "CN", Country: nm("China", "中国"), Region: nm("Guangdong", "广东"), City: nm("Shenzhen", "深圳")}),
		rec("198.51.100.0/24", place{Code: "JP", Country: nm("Japan", "日本"), Region: nm("Tokyo", "东京都"), City: nm("Shinjuku", "新宿")}),
		rec("192.0.2.0/24", place{Code: "DE", Country: nm("Germany", "")}),
		rec("198.18.0.0/24", place{Code: "CN", Country: nm("China", "中国"), Region: nm("Guangdong", "广东")}),
		rec("2001:db8::/32", place{Code: "SG", Country: nm("Singapore", "新加坡"), City: nm("Singapore", "新加坡")}),
		// DB-IP Lite's shape: the country has a Chinese name, the city and subdivision do not.
		rec("198.19.0.0/24", place{Code: "US", Country: nm("United States", "美国"), Region: nm("California", ""), City: nm("Mountain View", "")}),
		rec("198.19.1.0/24", place{Code: "CN", Country: nm("China", "中国"), Region: nm("Zhejiang", ""), City: nm("Hangzhou", "")}),
	})
}

func TestLookup(t *testing.T) {
	r := fixture(t)
	for _, tc := range []struct {
		name, addr, zh, en string
	}{
		{"a Chinese city shows the city alone", "203.0.113.7", "深圳", "Shenzhen"},
		{"a foreign city names its country", "198.51.100.200", "日本新宿", "Shinjuku, Japan"},
		{"a missing Chinese name falls back to English", "192.0.2.1", "Germany", "Germany"},
		{"a region without a city shows the region", "198.18.0.9", "广东", "Guangdong"},
		{"an English-only city is not mixed into a Chinese label", "198.19.0.5", "Mountain View, United States", "Mountain View, United States"},
		{"an English-only Chinese city", "198.19.1.5", "Hangzhou", "Hangzhou"},
		{"IPv6", "2001:db8:abcd::1", "新加坡", "Singapore"},
		{"an IPv4 address in IPv6 clothes", "::ffff:203.0.113.7", "深圳", "Shenzhen"},
		{"an IPv6 address with a zone", "2001:db8::1%eth0", "新加坡", "Singapore"},
		{"an address the database does not map", "8.8.8.8", "未知", "Unknown"},
		{"loopback", "127.0.0.1", "未知", "Unknown"},
		{"private", "10.1.2.3", "未知", "Unknown"},
		{"unique local", "fd00::1", "未知", "Unknown"},
		{"link local", "fe80::1", "未知", "Unknown"},
		{"unspecified", "0.0.0.0", "未知", "Unknown"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			place := r.Lookup(netip.MustParseAddr(tc.addr))
			if got := place.Label("zh"); got != tc.zh {
				t.Errorf("zh label of %s = %q, want %q", tc.addr, got, tc.zh)
			}
			if got := place.Label("en"); got != tc.en {
				t.Errorf("en label of %s = %q, want %q", tc.addr, got, tc.en)
			}
		})
	}
}

// The private check comes before the lookup, so a database that ever maps a private range cannot make an internal
// address look like a city.
func TestLookupSkipsPrivateRangesTheDatabaseMaps(t *testing.T) {
	r := iplocationtest.Open(t, []record{rec("10.0.0.0/8", place{Code: "CN", Country: nm("China", "中国"), City: nm("Beijing", "北京")})})
	if place := r.Lookup(netip.MustParseAddr("10.1.2.3")); place.Known() {
		t.Fatalf("a private address resolved to %q", place.Label("en"))
	}
}

func TestLookupNetwork(t *testing.T) {
	r := fixture(t)
	for _, tc := range []struct{ network, want string }{
		{"203.0.113.0/24", "Shenzhen"},
		{"2001:db8:1::/48", "Singapore"},
		{"203.0.113.9", "Shenzhen"},
		{"", "Unknown"},
		{"not a network", "Unknown"},
		{"10.0.0.0/24", "Unknown"},
	} {
		if got := r.LookupNetwork(tc.network).Label("en"); got != tc.want {
			t.Errorf("LookupNetwork(%q) = %q, want %q", tc.network, got, tc.want)
		}
	}
}

// The text a vendor's licence asks to be shown beside its data follows the database's own type, and a database whose
// licence asks for nothing, or none at all, shows nothing.
func TestAttribution(t *testing.T) {
	for _, tc := range []struct{ databaseType, want string }{
		{"GeoLite2-City", "GeoLite2 Data created by MaxMind, available from https://www.maxmind.com"},
		{"DBIP-City-Lite", "IP Geolocation by DB-IP (https://db-ip.com)"},
		{"Test-City", ""},
	} {
		r := iplocationtest.OpenType(t, tc.databaseType, nil)
		if got := r.Attribution(); !strings.Contains(got, tc.want) || (tc.want == "") != (got == "") {
			t.Errorf("%s: attribution %q, want %q", tc.databaseType, got, tc.want)
		}
	}
	var none *iplocation.Resolver
	if got := none.Attribution(); got != "" {
		t.Errorf("a node without a database shows %q", got)
	}
}

// With no database the feature is off: every address reads as unknown and nothing fails, on a nil resolver too.
func TestNoDatabaseDegradesToUnknown(t *testing.T) {
	for name, environ := range map[string][]string{"unset": nil, "empty": {"AXIOM_IP_LOCATION_DB="}} {
		t.Run(name, func(t *testing.T) {
			env := config.New(environ)
			cfg := iplocation.ReadConfig(env)
			if err := env.Err(); err != nil {
				t.Fatal(err)
			}
			r, err := iplocation.Open(cfg)
			if err != nil {
				t.Fatal(err)
			}
			assertUnknown(t, r)
		})
	}
	t.Run("nil", func(t *testing.T) { assertUnknown(t, nil) })
}

func assertUnknown(t *testing.T, r *iplocation.Resolver) {
	t.Helper()
	place := r.Lookup(netip.MustParseAddr("203.0.113.7"))
	if place.Known() || place.Label("zh") != "未知" || place.Label("en") != "Unknown" {
		t.Errorf("got %q", place.Label("en"))
	}
	if err := r.Close(); err != nil {
		t.Error(err)
	}
}

// A configured path that cannot be used stops the node at startup, naming the variable and never the path.
func TestUnusablePathFailsOpen(t *testing.T) {
	dir := t.TempDir()
	notDatabase := filepath.Join(dir, "not-a-database.mmdb")
	if err := os.WriteFile(notDatabase, []byte("this is not a MaxMind database"), 0o600); err != nil {
		t.Fatal(err)
	}
	for name, path := range map[string]string{
		"missing":        filepath.Join(dir, "absent.mmdb"),
		"a directory":    dir,
		"not a database": notDatabase,
	} {
		t.Run(name, func(t *testing.T) {
			_, err := iplocation.Open(iplocation.Config{Path: path})
			if err == nil {
				t.Fatal("Open accepted an unusable path")
			}
			if !strings.Contains(err.Error(), "AXIOM_IP_LOCATION_DB") {
				t.Errorf("the error %q does not name the variable", err)
			}
			if strings.Contains(err.Error(), dir) {
				t.Errorf("the error %q names the path", err)
			}
		})
	}
}
