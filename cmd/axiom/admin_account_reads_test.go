package main

import (
	"net/http"
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/platform/adminapi"
)

// TestListUsersByStatus: the three states are told apart and never overlap; a user who deactivated is not also a
// disabled one, and the filter narrows within a site like the others.
func TestListUsersByStatus(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	s := f.owner()
	for _, email := range []string{"active@example.com", "off@example.com", "gone@example.com"} {
		f.addUser(email, "")
	}
	f.run(`UPDATE accounts.users SET status = 'disabled' WHERE email = 'off@example.com'`,
		`UPDATE accounts.users SET status = 'disabled', deactivated_at = now() WHERE email = 'gone@example.com'`)
	for query, want := range map[string][]string{
		"status=active":      {"active@example.com", ownerEmail},
		"status=disabled":    {"off@example.com"},
		"status=deactivated": {"gone@example.com"},
		"":                   {"gone@example.com", "off@example.com", "active@example.com", ownerEmail},
		"status=deactivated&site_id=" + f.siteID():                   {"gone@example.com"},
		"status=deactivated&site_id=site_00000000000000000000000000": nil,
	} {
		got, _ := f.users(s, query)
		if emails := emailsOf(got); !slices.Equal(want, emails) {
			t.Errorf("%q: %v, want %v", query, emails, want)
		}
	}
	got, _ := f.users(s, "status=deactivated")
	if len(got) != 1 || got[0].DeactivatedAt == nil {
		t.Errorf("a deactivated user is listed with when: %+v", got)
	}
	expectAdmin(t, "listUsers status", f.do(http.MethodGet, "/users?status=nonsense", "", as(s)), http.StatusBadRequest, codeInvalidRequest)
}

// accountKeys reads the pages of listAccountKeys to the last page.
func (f adminFixture) accountKeys(s session, account string, limit string) (keys []adminapi.AccountKey, pages int) {
	f.t.Helper()
	cursor := ""
	for {
		path := "/accounts/" + account + "/keys?limit=" + limit
		if cursor != "" {
			path += "&cursor=" + cursor
		}
		rec := f.do(http.MethodGet, path, "", as(s))
		expectAdmin(f.t, "listAccountKeys "+path, rec, http.StatusOK, "")
		var list adminapi.AccountKeyList
		decode(f.t, rec, &list)
		keys = append(keys, list.Data...)
		pages++
		if list.NextCursor == nil || pages > 10 {
			return keys, pages
		}
		cursor = *list.NextCursor
	}
}

// insertKey gives the user's account a call key; extra is its status, expiry and last use as SQL values.
func (f adminFixture) insertKey(email, name, extra string, deleted bool) {
	f.t.Helper()
	gone := "NULL"
	if deleted {
		gone = "now()"
	}
	f.run(`INSERT INTO accounts.api_keys (id, site_id, account_id, workspace_id, kind, name, prefix, last4, secret_hash,
			secret_version, created_by, status, expires_at, last_used_at, deleted_at)
		SELECT uuidv7(), u.site_id, u.account_id, (SELECT id FROM accounts.workspaces w WHERE w.account_id = u.account_id LIMIT 1),
			'call', '` + name + `', 'sk-ax-v1-', 'wxyz', sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 1, u.id, ` + extra + `, ` + gone + `
		FROM accounts.users u WHERE u.email = '` + email + `'`)
}

// checkKeyFields: a key with its expiry and last use is listed with them, one without is listed without.
func checkKeyFields(t *testing.T, second, first adminapi.AccountKey) {
	t.Helper()
	if second.Kind != "call" || second.Prefix != "sk-ax-v1-" || second.Last4 != "wxyz" || !second.Disabled ||
		second.ExpiresAt == nil || second.ExpiresAt.Year() != 2031 || second.LastUsedAt == nil || second.LastUsedAt.Year() != 2030 {
		t.Errorf("a key with its expiry and last use: %+v", second)
	}
	if first.Disabled || first.ExpiresAt != nil || first.LastUsedAt != nil {
		t.Errorf("a key without them: %+v", first)
	}
}

// TestListAccountKeys: an account's own keys, deleted ones left out, newest first in pages, with the fields a support
// page reads and no secret; another account's keys are not mixed in, and an unknown account is a 404.
func TestListAccountKeys(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	s := f.owner()
	f.addUser("alice@example.com", "")
	f.addUser("bob@example.com", "")
	f.insertKey("alice@example.com", "first", `'active', NULL, NULL`, false)
	f.insertKey("alice@example.com", "removed", `'active', NULL, NULL`, true)
	f.insertKey("bob@example.com", "bobs", `'active', NULL, NULL`, false)
	f.insertKey("alice@example.com", "second", `'disabled', '2031-01-02T03:04:05Z', '2030-01-02T03:04:05Z'`, false)
	alice := f.accountOf("alice@example.com")

	keys, pages := f.accountKeys(s, alice, "1")
	var names []string
	for _, k := range keys {
		names = append(names, k.Name)
	}
	if diff := cmp.Diff([]string{"second", "first"}, names); diff != "" || pages != 2 {
		t.Errorf("alice's keys in pages of 1: %d pages (-want +got):\n%s", pages, diff)
	}
	checkKeyFields(t, keys[0], keys[1])
	for _, id := range []string{"acct_00000000000000000000000000", "nonsense", f.userOf("alice@example.com")} {
		expectAdmin(t, "listAccountKeys "+id, f.do(http.MethodGet, "/accounts/"+id+"/keys", "", as(s)), http.StatusNotFound, codeNotFound)
	}
	expectAdmin(t, "listAccountKeys cursor", f.do(http.MethodGet, "/accounts/"+alice+"/keys?cursor=nonsense", "", as(s)), http.StatusBadRequest, codeInvalidRequest)
}

// TestGetAccountFailover: the default for an account that never chose, and the stored choice for one that did; an
// unknown account is a 404.
func TestGetAccountFailover(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	s := f.owner()
	f.addUser("alice@example.com", "")
	f.addUser("bob@example.com", "")
	read := func(account string) adminapi.AccountFailover {
		rec := f.do(http.MethodGet, "/accounts/"+account+"/failover", "", as(s))
		expectAdmin(t, "getAccountFailover", rec, http.StatusOK, "")
		var got adminapi.AccountFailover
		decode(t, rec, &got)
		return got
	}
	alice, bob := f.accountOf("alice@example.com"), f.accountOf("bob@example.com")
	if diff := cmp.Diff(adminapi.AccountFailover{Fallbacks: true}, read(alice)); diff != "" {
		t.Errorf("the default (-want +got):\n%s", diff)
	}
	f.run(`INSERT INTO routing.account_failover (account_id, site_id, fallbacks, timeout_seconds)
		SELECT account_id, site_id, false, 12 FROM accounts.users WHERE email = 'alice@example.com'`)
	if diff := cmp.Diff(adminapi.AccountFailover{Fallbacks: false, TimeoutSeconds: new(12)}, read(alice)); diff != "" {
		t.Errorf("alice's choice (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(adminapi.AccountFailover{Fallbacks: true}, read(bob)); diff != "" {
		t.Errorf("another account keeps the default (-want +got):\n%s", diff)
	}
	expectAdmin(t, "getAccountFailover", f.do(http.MethodGet, "/accounts/acct_00000000000000000000000000/failover", "", as(s)), http.StatusNotFound, codeNotFound)
}
