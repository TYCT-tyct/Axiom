package main

import (
	"net/netip"
	"testing"

	"axiom/internal/accounts"
	"axiom/internal/platform/iplocationtest"
)

// TestSessionDevicePlace: the device list carries the place in both languages when the database knows it, leaves it out
// when it does not, and never carries the address it was resolved from.
func TestSessionDevicePlace(t *testing.T) {
	r := iplocationtest.Open(t, []iplocationtest.Record{{Prefix: "203.0.113.0/24", Place: iplocationtest.Place{
		Code: "CN", Country: iplocationtest.Names{EN: "China", ZH: "中国"}, City: iplocationtest.Names{EN: "Shenzhen", ZH: "深圳"},
	}}})
	for _, tc := range []struct {
		name, addr string
		zh, en     string
		shown      bool
	}{
		{"a known place", "203.0.113.7", "深圳", "Shenzhen", true},
		{"an address the database does not map", "8.8.8.8", "", "", false},
		{"a private address", "10.0.0.5", "", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := sessionDevice(accounts.SessionDevice{IPGroup: tc.addr, Place: r.Lookup(netip.MustParseAddr(tc.addr))})
			if !tc.shown {
				if got.Location != nil {
					t.Fatalf("location %+v, want none", got.Location)
				}
				return
			}
			if got.Location == nil || got.Location.Zh == nil || got.Location.En == nil || *got.Location.Zh != tc.zh || *got.Location.En != tc.en {
				t.Fatalf("location %+v, want %s / %s", got.Location, tc.zh, tc.en)
			}
		})
	}
}

// TestSessionListCredit: the database's credit travels with the list only when a place in it is shown.
func TestSessionListCredit(t *testing.T) {
	r := iplocationtest.OpenType(t, "GeoLite2-City", []iplocationtest.Record{{Prefix: "203.0.113.0/24", Place: iplocationtest.Place{
		Code: "CN", Country: iplocationtest.Names{EN: "China", ZH: "中国"}, City: iplocationtest.Names{EN: "Shenzhen", ZH: "深圳"},
	}}})
	known := accounts.SessionDevice{Place: r.Lookup(netip.MustParseAddr("203.0.113.7"))}
	unknown := accounts.SessionDevice{Place: r.Lookup(netip.MustParseAddr("8.8.8.8"))}
	for _, tc := range []struct {
		name        string
		devices     []accounts.SessionDevice
		attribution string
		shown       bool
	}{
		{"a place is shown", []accounts.SessionDevice{unknown, known}, r.Attribution(), true},
		{"no place is shown", []accounts.SessionDevice{unknown}, r.Attribution(), false},
		{"the database asks for no credit", []accounts.SessionDevice{known}, "", false},
		{"no devices", nil, r.Attribution(), false},
	} {
		list := sessionList(tc.devices, tc.attribution)
		if got := list.LocationSource != nil; got != tc.shown {
			t.Errorf("%s: credit shown %v, want %v", tc.name, got, tc.shown)
		}
		if list.Sessions == nil {
			t.Errorf("%s: the list has no sessions member", tc.name)
		}
	}
}
