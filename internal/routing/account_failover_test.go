package routing_test

import (
	"slices"
	"testing"
	"time"

	"axiom/internal/catalog"
	"axiom/internal/routing"
)

// TestAccountFailover: the account's setting decides whether the plan holds other lines after the first, the request's
// own provider.allow_fallbacks decides it for that request, and the account's timeout rides on the plan whatever the
// rest says. Another account, and the request's models fallback, are not touched (docs/domains/routing.md「账户的失败换线路」).
func TestAccountFailover(t *testing.T) {
	t.Parallel()
	const (
		unset = iota
		allow
		forbid
	)
	cases := []struct {
		name    string
		setting *routing.Failover // nil: the account never set it
		request int               // what the request's provider.allow_fallbacks says
		want    []routing.EndpointID
		wait    time.Duration
	}{
		{"no setting", nil, unset, []routing.EndpointID{ep(1), ep(2), ep(3)}, 0},
		{"on with a timeout", &routing.Failover{Timeout: 8 * time.Second}, unset, []routing.EndpointID{ep(1), ep(2), ep(3)}, 8 * time.Second},
		{"off", &routing.Failover{Off: true}, unset, []routing.EndpointID{ep(1)}, 0},
		{"off with a timeout", &routing.Failover{Off: true, Timeout: 5 * time.Second}, unset, []routing.EndpointID{ep(1)}, 5 * time.Second},
		{"off, the request allows", &routing.Failover{Off: true, Timeout: 15 * time.Second}, allow, []routing.EndpointID{ep(1), ep(2), ep(3)}, 15 * time.Second},
		{"on, the request forbids", &routing.Failover{}, forbid, []routing.EndpointID{ep(1)}, 0},
		{"off, the request forbids too", &routing.Failover{Off: true}, forbid, []routing.EndpointID{ep(1)}, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			var rules []routing.AccountRule
			if tc.setting != nil {
				rules = append(rules, routing.FailoverRule{Account: acct, Failover: *tc.setting})
			}
			r := threeLines(t, rules...)
			in := input()
			in.Override.NoFallbacks, in.Override.FallbacksAllowed = tc.request == forbid, tc.request == allow
			p := mustPlan(t, r, in)
			if got := endpointsOf(p); !slices.Equal(got, tc.want) || p.HeaderWait != tc.wait {
				t.Errorf("the plan tries %v with a wait of %v, want %v and %v", got, p.HeaderWait, tc.want, tc.wait)
			}
			// The record names only what the request itself changed, not what the account's setting did.
			if named := slices.Contains(p.Record.Overrides.Names(), "allow_fallbacks"); named != (tc.request == forbid) {
				t.Errorf("the record's overrides are %v", p.Record.Overrides)
			}
			// Another account of the same snapshot routes by the default.
			in.Admission.Account, in.Override = routing.AccountID(id(900)), routing.Override{}
			if p := mustPlan(t, r, in); len(p.Entries) != 3 || p.HeaderWait != 0 {
				t.Errorf("another account's plan is %v with a wait of %v", endpointsOf(p), p.HeaderWait)
			}
		})
	}
}

// threeLines is a router whose snapshot holds three lines of one model at rising prices, so the cheapest-first preset
// orders them 1, 2, 3, and the accounts' rules.
func threeLines(t *testing.T, rules ...routing.AccountRule) *routing.Router {
	t.Helper()
	r := mustRouter(t)
	var endpoints []routing.Endpoint
	for n := 1; n <= 3; n++ {
		price := []string{"", "0.000001", "0.000002", "0.000003"}[n]
		endpoints = append(endpoints, endpoint(t, n, func(e *routing.Endpoint) { e.Price.Schedule = schedule(t, price, price, "") }))
	}
	preset := openPreset()
	preset.Strategy = routing.Cheapest
	snap, err := r.NewSnapshot(time.Now(), endpoints, []routing.Preset{preset}, rules...)
	if err != nil {
		t.Fatal(err)
	}
	r.Replace(snap)
	return r
}

func mustPlan(t *testing.T, r *routing.Router, in routing.Input) routing.Plan {
	t.Helper()
	p, wait, err := r.Plan(in)
	if wait != nil || err != nil {
		t.Fatalf("plan: wait %v, error %v", wait, err)
	}
	return p
}

// TestAccountFailoverKeepsTheModelsFallback: with the account's failover off, each model keeps its first line, so a
// request's own models list still moves to the next model, as OpenRouter's allow_fallbacks leaves models alone.
func TestAccountFailoverKeepsTheModelsFallback(t *testing.T) {
	t.Parallel()
	r := mustRouter(t)
	endpoints := []routing.Endpoint{
		endpoint(t, 1), endpoint(t, 2),
		endpoint(t, 3, func(e *routing.Endpoint) { e.Model = other }),
	}
	snap, err := r.NewSnapshot(time.Now(), endpoints, []routing.Preset{openPreset()},
		routing.FailoverRule{Account: acct, Off: true})
	if err != nil {
		t.Fatal(err)
	}
	r.Replace(snap)
	in := input()
	in.Models = []catalog.ModelID{model, other}
	p, _, err := r.Plan(in)
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Entries) != 2 || p.Entries[0].Model != model || p.Entries[1].Model != other {
		t.Fatalf("the plan is %v, want one line of each model", endpointsOf(p))
	}
}

// TestAccountFailoverHoldsWithAnOrder: a request's order picks which line comes first, but with the account's failover
// off only that one is planned; only an explicit allow_fallbacks: true brings the rest back.
func TestAccountFailoverHoldsWithAnOrder(t *testing.T) {
	t.Parallel()
	r := threeLines(t, routing.FailoverRule{Account: acct, Off: true})
	for _, tc := range []struct {
		name  string
		allow bool
		want  []routing.EndpointID
	}{
		{"an order alone", false, []routing.EndpointID{ep(3)}},
		{"an order with allow_fallbacks", true, []routing.EndpointID{ep(3), ep(2), ep(1)}},
	} {
		in := input()
		in.Override.OrderNames, in.Override.FallbacksAllowed = []string{"g3", "g2"}, tc.allow
		if got := endpointsOf(mustPlan(t, r, in)); !slices.Equal(got, tc.want) {
			t.Errorf("%s: the plan tries %v, want %v", tc.name, got, tc.want)
		}
	}
}

// TestAccountFailoverKeepsThePlatformOutAfterAKey: with the account's failover off, a model the account has its own key
// for is served by that key alone, even when the key itself allows falling back and is full right now; with failover on
// the key's own choice stands.
func TestAccountFailoverKeepsThePlatformOutAfterAKey(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name      string
		off, full bool
		want      []routing.EndpointID // nil: a wait
	}{
		{"on, the key has room", false, false, []routing.EndpointID{ep(2), ep(1)}},
		{"on, the key is full", false, true, []routing.EndpointID{ep(1)}},
		{"off, the key has room", true, false, []routing.EndpointID{ep(2)}},
		{"off, the key is full", true, true, nil},
	} {
		var room credentialCapacity
		room.free.Store(!tc.full)
		own := endpoint(t, 2, func(e *routing.Endpoint) { e.Byok, e.ByokFallback, e.Capacity = true, true, &room })
		r := mustRouter(t)
		snap, err := r.NewSnapshot(time.Now(), []routing.Endpoint{endpoint(t, 1), own}, []routing.Preset{openPreset()},
			routing.FailoverRule{Account: acct, Off: tc.off})
		if err != nil {
			t.Fatal(err)
		}
		r.Replace(snap)
		p, wait, err := r.Plan(input())
		if got := endpointsOf(p); err != nil || !slices.Equal(got, tc.want) || (wait != nil) != (tc.want == nil) {
			t.Errorf("%s: the plan tries %v (wait %v, error %v), want %v", tc.name, got, wait, err, tc.want)
		}
	}
}

func endpointsOf(p routing.Plan) []routing.EndpointID {
	out := make([]routing.EndpointID, len(p.Entries))
	for i, e := range p.Entries {
		out[i] = e.Endpoint
	}
	return out
}
