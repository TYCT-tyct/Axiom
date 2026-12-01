package main

import (
	"net/http"
	"testing"
	"time"
	"uuid"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/platform/consoleapi"
)

// rateView is the parts of a key's request allowance a test compares; -1 stands for absent.
type rateView struct{ Own, Account, Effective int }

func rateOf(k consoleapi.Key) rateView {
	v := rateView{Own: -1, Account: -1, Effective: -1}
	if k.RateRequests != nil {
		v.Own = *k.RateRequests
	}
	if k.AccountRateRequests != nil {
		v.Account = *k.AccountRateRequests
	}
	if k.EffectiveRateRequests != nil {
		v.Effective = *k.EffectiveRateRequests
	}
	return v
}

func (f consoleFixture) setKeyRate(s session, id, body string, status int) consoleapi.Key {
	f.t.Helper()
	rec := f.do(http.MethodPut, "/keys/"+id+"/rate-limit", body, as(s))
	var key consoleapi.Key
	if status == http.StatusOK {
		expect(f.t, "setKeyRateLimit "+body, rec, status, "")
		decode(f.t, rec, &key)
		return key
	}
	expect(f.t, "setKeyRateLimit "+body, rec, status, consoleapi.ErrorCodeInvalidRequest)
	return key
}

func (f consoleFixture) readKey(s session, id string) consoleapi.Key {
	f.t.Helper()
	var key consoleapi.Key
	decode(f.t, f.do(http.MethodGet, "/keys/"+id, "", as(s)), &key)
	return key
}

// TestKeyRateLimit: a call key shows its own allowance, the account's and what applies; a user may tighten it or give
// it back to the account, never loosen it past the account's, and a refusal names the field and changes nothing; a
// management key has none; changing the key's other settings leaves it alone.
func TestKeyRateLimit(t *testing.T) {
	t.Parallel()
	f := newConsoleFixture(t)
	s := f.owner()
	const site = 6000 // the allowance of an account that sets none
	key := f.createKey(s, `{"name":"Rated"}`).Key
	if diff := cmp.Diff(rateView{-1, site, site}, rateOf(key)); diff != "" {
		t.Errorf("a new key inherits the account's (-want +got):\n%s", diff)
	}

	for _, step := range []struct {
		name   string
		body   string
		status int
		want   rateView // the key afterwards
	}{
		{"tighten", `{"requests":50}`, http.StatusOK, rateView{50, site, 50}},
		{"as high as the account", `{"requests":6000}`, http.StatusOK, rateView{site, site, site}},
		{"above the account", `{"requests":6001}`, http.StatusBadRequest, rateView{site, site, site}},
		{"unlimited under a limited account", `{"requests":0}`, http.StatusBadRequest, rateView{site, site, site}},
		{"inherit again", `{"requests":null}`, http.StatusOK, rateView{-1, site, site}},
		{"without the field", `{}`, http.StatusBadRequest, rateView{-1, site, site}},
	} {
		got := f.setKeyRate(s, key.Id, step.body, step.status)
		if step.status == http.StatusOK {
			if diff := cmp.Diff(step.want, rateOf(got)); diff != "" {
				t.Errorf("%s: the response (-want +got):\n%s", step.name, diff)
			}
		}
		if diff := cmp.Diff(step.want, rateOf(f.readKey(s, key.Id))); diff != "" {
			t.Errorf("%s: the key afterwards (-want +got):\n%s", step.name, diff)
		}
	}
	rec := f.do(http.MethodPut, "/keys/"+key.Id+"/rate-limit", `{"requests":6001}`, as(s))
	if fields := errorOf(t, rec).Fields; fields == nil || len(*fields) != 1 || (*fields)[0].Pointer != "/requests" {
		t.Errorf("a refusal names the request's field: %s", rec.Body)
	}

	// An account whose allowance falls below the key's own leaves the key held to the stricter.
	f.setKeyRate(s, key.Id, `{"requests":50}`, http.StatusOK)
	f.run(`UPDATE accounts.accounts SET rate_requests = 40`)
	if diff := cmp.Diff(rateView{50, 40, 40}, rateOf(f.readKey(s, key.Id))); diff != "" {
		t.Errorf("the account is tightened below the key (-want +got):\n%s", diff)
	}

	// The key's other settings are replaced without touching its allowance.
	expect(t, "updateKey", f.do(http.MethodPut, "/keys/"+key.Id, `{"name":"Renamed","disabled":false}`, as(s)), http.StatusOK, "")
	if diff := cmp.Diff(rateView{50, 40, 40}, rateOf(f.readKey(s, key.Id))); diff != "" {
		t.Errorf("after updateKey (-want +got):\n%s", diff)
	}
}

// TestUpdateKeyRateLimit: the allowance sent with a key's settings is saved in the same transaction, so a save either
// takes both or neither: a refusal of the settings (checked in the transaction, after the allowance was set) leaves the
// allowance as it was, and a refused allowance leaves the settings as they were. Left out, the allowance is not touched;
// null gives it back to the account.
func TestUpdateKeyRateLimit(t *testing.T) {
	t.Parallel()
	f := newConsoleFixture(t)
	s := f.owner()
	const site = 6000
	key := f.createKey(s, `{"name":"Rated","rate_requests":100}`).Key
	for _, step := range []struct {
		name, body string
		status     int
		code       consoleapi.ErrorCode
		want       rateView
		wantName   string
	}{
		{"a refused preset after a valid allowance", `{"name":"Renamed","disabled":false,"preset_id":"` + uuid.NewV7().String() + `","rate_limit":{"requests":50}}`, http.StatusBadRequest, consoleapi.ErrorCodePresetNotSelectable, rateView{100, site, 100}, "Rated"},
		{"a refused allowance with valid settings", `{"name":"Renamed","disabled":false,"rate_limit":{"requests":6001}}`, http.StatusBadRequest, consoleapi.ErrorCodeInvalidRequest, rateView{100, site, 100}, "Rated"},
		{"both saved", `{"name":"Renamed","disabled":false,"rate_limit":{"requests":50}}`, http.StatusOK, "", rateView{50, site, 50}, "Renamed"},
		{"the allowance left out", `{"name":"Again","disabled":false}`, http.StatusOK, "", rateView{50, site, 50}, "Again"},
		{"null gives it back to the account", `{"name":"Again","disabled":false,"rate_limit":{"requests":null}}`, http.StatusOK, "", rateView{-1, site, site}, "Again"},
	} {
		expect(t, step.name, f.do(http.MethodPut, "/keys/"+key.Id, step.body, as(s)), step.status, step.code)
		got := f.readKey(s, key.Id)
		if diff := cmp.Diff(step.want, rateOf(got)); diff != "" {
			t.Errorf("%s: the allowance afterwards (-want +got):\n%s", step.name, diff)
		}
		if got.Name != step.wantName {
			t.Errorf("%s: name %q, want %q", step.name, got.Name, step.wantName)
		}
	}
}

// TestNewKeyRateLimit: an allowance can be given when a key is made, under the same rule; a management key has none to
// give or show.
func TestNewKeyRateLimit(t *testing.T) {
	t.Parallel()
	f := newConsoleFixture(t)
	s := f.owner()
	if diff := cmp.Diff(rateView{100, 6000, 100}, rateOf(f.createKey(s, `{"name":"Rated","rate_requests":100}`).Key)); diff != "" {
		t.Errorf("a new key with an allowance (-want +got):\n%s", diff)
	}
	rec := f.do(http.MethodPost, "/keys", `{"name":"Over","rate_requests":6001}`, as(s))
	expect(t, "an allowance above the account's", rec, http.StatusBadRequest, consoleapi.ErrorCodeInvalidRequest)
	if fields := errorOf(t, rec).Fields; fields == nil || len(*fields) != 1 || (*fields)[0].Pointer != "/rate_requests" {
		t.Errorf("a refusal names the request's field: %s", rec.Body)
	}
	if got := f.text("SELECT count(*)::text FROM accounts.api_keys WHERE name = 'Over'"); got != "0" {
		t.Errorf("%s keys were made by the refused request", got)
	}

	soon := time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
	manager := f.createKey(s, `{"name":"Manager","kind":"management","expires_at":"`+soon+`"}`).Key
	if diff := cmp.Diff(rateView{-1, -1, -1}, rateOf(manager)); diff != "" {
		t.Errorf("a management key shows none (-want +got):\n%s", diff)
	}
	f.setKeyRate(s, manager.Id, `{"requests":1}`, http.StatusBadRequest)
	expect(t, "an allowance on a new management key", f.do(http.MethodPost, "/keys", `{"name":"M2","kind":"management","expires_at":"`+soon+`","rate_requests":1}`, as(s)),
		http.StatusBadRequest, consoleapi.ErrorCodeInvalidRequest)
}
