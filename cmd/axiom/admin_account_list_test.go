package main

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
	"time"
	"uuid"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/accounts"
	"axiom/internal/platform/adminapi"
)

// accountPages reads the pages of listAccounts a query leads to, following the cursor to the last page.
func (f adminFixture) accountPages(s session, query string) ([]adminapi.AccountSummary, int) {
	f.t.Helper()
	var list []adminapi.AccountSummary
	cursor, pages := "", 0
	for {
		path := "/accounts?" + query
		if cursor != "" {
			path += "&cursor=" + cursor
		}
		rec := f.do(http.MethodGet, path, "", as(s))
		expectAdmin(f.t, "listAccounts "+path, rec, http.StatusOK, "")
		var page adminapi.AccountList
		decode(f.t, rec, &page)
		list = append(list, page.Data...)
		pages++
		if page.NextCursor == nil {
			return list, pages
		}
		if pages > 20 {
			f.t.Fatal("listAccounts pages without end")
		}
		cursor = *page.NextCursor
	}
}

// spend writes what a subject of the account of the email was charged in the window that starts at the SQL time.
func (f adminFixture) spend(subject, email, at string, spent int64) {
	f.t.Helper()
	f.run(fmt.Sprintf(`INSERT INTO billing.spend (subject, window_start, site_id, account_id, spent)
		SELECT %s, %s, u.site_id, u.account_id, %d FROM accounts.users u WHERE u.email = '%s'`, subject, at, spent, email))
}

// workspaceOf is SQL for the default workspace of the account of the email.
func workspaceOf(email string) string {
	return `(SELECT w.id FROM accounts.workspaces w JOIN accounts.users u ON u.account_id = w.account_id
		WHERE u.email = '` + email + `' AND w.is_default)`
}

const monthStart = `date_trunc('month', clock_timestamp(), 'UTC')`

// moneyUsers is the main site's owner (an admin), alice with money, keys and a name, and bob, a support person whose
// one session was signed out.
func moneyUsers(t *testing.T) (adminFixture, session) {
	t.Helper()
	f := newAdminFixture(t)
	s := f.owner()
	f.addUser("alice@example.com", "")
	f.addUser("bob@example.com", "support")
	f.signIn("bob@example.com")
	f.run(`UPDATE accounts.accounts SET name = 'Alice Liddell' WHERE id = (SELECT account_id FROM accounts.users WHERE email = 'alice@example.com')`,
		`UPDATE accounts.accounts SET name = 'Zed' WHERE id = (SELECT account_id FROM accounts.users WHERE email = 'bob@example.com')`,
		`UPDATE billing.balances SET balance = 1500, reserved = 20, frozen = 30 WHERE account_id = (SELECT account_id FROM accounts.users WHERE email = 'alice@example.com')`,
		`UPDATE accounts.sessions SET revoked_at = now(), last_seen_at = '2031-01-01T00:00:00Z' WHERE user_id = (SELECT id FROM accounts.users WHERE email = 'bob@example.com')`)
	f.insertKey("alice@example.com", "used", "'active', NULL, '2026-01-02T03:04:05Z'", false)
	f.insertKey("alice@example.com", "gone", "'active', NULL, '2026-01-03T03:04:05Z'", true)
	// The month starts at its first instant in UTC: the window that starts there counts, the one a second before does
	// not, and a key's rows repeat its workspace's, so they are never added again.
	f.spend(workspaceOf("alice@example.com"), "alice@example.com", monthStart, 700)
	f.spend(workspaceOf("alice@example.com"), "alice@example.com", monthStart+" - interval '1 second'", 50_000)
	f.spend("(SELECT id FROM accounts.api_keys WHERE name = 'used')", "alice@example.com", monthStart, 700)
	f.spend(workspaceOf("bob@example.com"), "bob@example.com", monthStart, 9)
	return f, s
}

// TestListUsersMoneyAndActivity: each user is listed with their name, their own account's balance and this month's
// spending in the site's currency, when they were last active, and the platform roles they hold.
func TestListUsersMoneyAndActivity(t *testing.T) {
	t.Parallel()
	f, s := moneyUsers(t)
	users, _ := f.users(s, "")
	byEmail := map[string]adminapi.UserSummary{}
	for _, u := range users {
		byEmail[u.Email] = u
	}
	usd := func(amount string) *adminapi.Money { return &adminapi.Money{Amount: amount, Currency: "USD"} }
	keyUse := time.Date(2026, 1, 3, 3, 4, 5, 0, time.UTC) // the deleted key's: a deleted key was still used then
	type row struct {
		Name           *string
		Balance, Spent *adminapi.Money
		Active         *time.Time
		Roles          *[]string
	}
	rowOf := func(u adminapi.UserSummary) row {
		return row{u.DisplayName, u.Balance, u.SpentThisMonth, u.LastActiveAt, u.PlatformRoles}
	}
	for email, want := range map[string]row{
		"alice@example.com": {new("Alice Liddell"), usd("1500"), usd("700"), &keyUse, &[]string{}},
		"bob@example.com":   {new("Zed"), usd("0"), usd("9"), nil, &[]string{"support"}},
	} {
		if diff := cmp.Diff(want, rowOf(byEmail[email]), cmp.Comparer(time.Time.Equal)); diff != "" {
			t.Errorf("%s as listed (-want +got):\n%s", email, diff)
		}
	}
	owner := rowOf(byEmail[ownerEmail])
	if owner.Active == nil || time.Since(*owner.Active) > time.Hour || !cmp.Equal(owner.Roles, &[]string{"admin"}) {
		t.Errorf("the owner, whose session is in use, as listed: %+v", owner)
	}
}

// TestListMoneyStaysInItsSite: a balance or spending row tagged with another site than its account's is not that
// account's money, in either list or in the account's own read, which agree.
func TestListMoneyStaysInItsSite(t *testing.T) {
	t.Parallel()
	f, s := moneyUsers(t)
	child := f.childSite()
	f.run(fmt.Sprintf(`INSERT INTO billing.spend (subject, window_start, site_id, account_id, spent)
			SELECT %s, %s + interval '1 hour', '%s', u.account_id, 400 FROM accounts.users u WHERE u.email = 'alice@example.com'`,
		workspaceOf("alice@example.com"), monthStart, child),
		fmt.Sprintf(`UPDATE billing.balances SET site_id = '%s', balance = 77 WHERE account_id = (SELECT account_id FROM accounts.users WHERE email = 'bob@example.com')`, child))
	users, _ := f.users(s, "")
	accts, _ := f.accountPages(s, "")
	spent, balance := map[string]string{}, map[string]string{}
	for _, u := range users {
		spent[u.Email], balance[u.Email] = u.SpentThisMonth.Amount, u.Balance.Amount
	}
	for _, a := range accts {
		spent[a.Name], balance[a.Name] = a.SpentThisMonth.Amount, a.Balance.Amount
	}
	rec := f.do(http.MethodGet, "/accounts/"+f.accountOf("alice@example.com"), "", as(s))
	expectAdmin(t, "getAccount", rec, http.StatusOK, "")
	var detail adminapi.AccountDetail
	decode(t, rec, &detail)
	spent["detail"] = detail.Balance.SpentThisMonth.Amount
	want := map[string]string{"alice@example.com": "700", "Alice Liddell": "700", "detail": "700"}
	for key, amount := range want {
		if spent[key] != amount {
			t.Errorf("%s spent %s this month, want %s", key, spent[key], amount)
		}
	}
	rec = f.do(http.MethodGet, "/accounts/"+f.accountOf("bob@example.com"), "", as(s))
	expectAdmin(t, "getAccount bob", rec, http.StatusOK, "")
	decode(t, rec, &detail)
	if balance["bob@example.com"] != "0" || balance["Zed"] != "0" || detail.Balance.Balance.Amount != "0" {
		t.Errorf("bob's balance, whose row is another site's: %s, %s and %s in the detail, want 0",
			balance["bob@example.com"], balance["Zed"], detail.Balance.Balance.Amount)
	}
}

// TestListUsersSearch: the search is the start of the email or of the name, without regard to case, and literal.
func TestListUsersSearch(t *testing.T) {
	t.Parallel()
	f, s := moneyUsers(t)
	for query, want := range map[string][]string{
		"search=ali":                       {"alice@example.com"},
		"search=ALICE%20L":                 {"alice@example.com"},
		"search=zed":                       {"bob@example.com"},
		"search=bo":                        {"bob@example.com"},
		"search=liddell":                   nil,
		"search=%25":                       nil,
		"search=_ed":                       nil,
		"search=o&limit=1":                 {ownerEmail},
		"search=ali&email_prefix=bob":      nil,
		"search=zed&status=active":         {"bob@example.com"},
		"search=ali&site_id=" + f.siteID(): {"alice@example.com"},
		"search=ali&site_id=site_00000000000000000000000000": nil,
	} {
		got, _ := f.users(s, query)
		if emails := emailsOf(got); !slices.Equal(want, emails) {
			t.Errorf("%s: %v, want %v", query, emails, want)
		}
	}
	expectAdmin(t, "listUsers search=", f.do(http.MethodGet, "/users?search=", "", as(s)), http.StatusBadRequest, codeInvalidRequest)
}

// accountsFixture adds, to moneyUsers, a team in the main site with alice and bob as members, its own workspace and
// money, alice's account on a tier of its own, and an account in another site.
type accountsFixture struct {
	adminFixture
	s       session
	special string // the tier alice's account is on, as the API writes it
}

func newAccountsFixture(t *testing.T) accountsFixture {
	t.Helper()
	f, s := moneyUsers(t)
	child := f.childSite()
	team, teamWorkspace, other, special := uuid.NewV7(), uuid.NewV7(), uuid.NewV7(), uuid.NewV7()
	main := `(SELECT id FROM accounts.sites WHERE is_main)`
	f.run(fmt.Sprintf(`INSERT INTO accounts.accounts (id, site_id, kind, name, status, tier_id)
			SELECT '%s', id, 'organization', 'Acme Team', 'disabled', default_tier_id FROM accounts.sites WHERE is_main`, team),
		fmt.Sprintf(`INSERT INTO accounts.members (site_id, account_id, account_kind, user_id, user_account_id, role_id)
			SELECT u.site_id, '%s', 'organization', u.id, u.account_id, (SELECT id FROM accounts.roles WHERE name = 'member' AND builtin)
			FROM accounts.users u WHERE u.email IN ('alice@example.com', 'bob@example.com')`, team),
		fmt.Sprintf(`INSERT INTO accounts.workspaces (id, site_id, account_id, name, status, is_default) VALUES ('%s', %s, '%s', 'Default', 'active', true)`,
			teamWorkspace, main, team),
		fmt.Sprintf(`INSERT INTO billing.balances (account_id, site_id, balance) VALUES ('%s', %s, 42)`, team, main),
		fmt.Sprintf(`INSERT INTO billing.spend (subject, window_start, site_id, account_id, spent) VALUES ('%s', %s, %s, '%s', 5)`,
			teamWorkspace, monthStart, main, team),
		fmt.Sprintf(`INSERT INTO accounts.accounts (id, site_id, kind, name, status, tier_id)
			SELECT '%s', id, 'personal', 'Alien', 'active', default_tier_id FROM accounts.sites WHERE id = '%s'`, other, child),
		fmt.Sprintf(`INSERT INTO accounts.tiers (id, site_id, name) SELECT '%s', id, 'Special' FROM accounts.sites WHERE is_main`, special),
		fmt.Sprintf(`UPDATE accounts.accounts SET tier_id = '%s' WHERE id = (SELECT account_id FROM accounts.users WHERE email = 'alice@example.com')`, special))
	return accountsFixture{f, s, accounts.TierID(special).TypeID()}
}

func accountNames(list []adminapi.AccountSummary) []string {
	names := make([]string, len(list))
	for i, a := range list {
		names[i] = a.Name
	}
	return names
}

// TestListAccounts: every account newest first, with its kind, tier, money in its site's currency, keys that are not
// deleted and members; an account with no balance row has nothing.
func TestListAccounts(t *testing.T) {
	t.Parallel()
	f := newAccountsFixture(t)
	list, pages := f.accountPages(f.s, "")
	if want := []string{"Alien", "Acme Team", "Zed", "Alice Liddell"}; pages != 1 || !slices.Equal(accountNames(list)[:4], want) || len(list) != 5 {
		t.Fatalf("all the accounts: %v in %d pages, want %v and the owner's", accountNames(list), pages, want)
	}
	usd := func(amount string) adminapi.Money { return adminapi.Money{Amount: amount, Currency: "USD"} }
	type row struct {
		Kind           adminapi.AccountSummaryKind
		Suspended      bool
		Tier           string
		Balance, Spent adminapi.Money
		Keys, Members  int64
	}
	got := make([]row, 4)
	for i, a := range list[:4] {
		got[i] = row{a.Kind, a.CallsSuspended, a.Tier.Name, a.Balance, a.SpentThisMonth, a.KeyCount, a.MemberCount}
	}
	want := []row{
		{"personal", false, "Other", usd("0"), usd("0"), 0, 0},
		{"organization", true, "Default", usd("42"), usd("5"), 0, 2},
		{"personal", false, "Default", usd("0"), usd("9"), 0, 1},
		{"personal", false, "Special", usd("1500"), usd("700"), 1, 1},
	}
	if diff := cmp.Diff(want, got); diff != "" || time.Since(list[0].CreatedAt) > time.Hour {
		t.Errorf("the accounts as listed (-want +got):\n%s", diff)
	}
}

// TestListAccountsFilters: by kind, tier, site and search, which narrow one another, in pages that follow each other;
// the main site's accounts never include another site's.
func TestListAccountsFilters(t *testing.T) {
	t.Parallel()
	f := newAccountsFixture(t)
	all, _ := f.accountPages(f.s, "")
	paged, pages := f.accountPages(f.s, "limit=2")
	if !slices.Equal(accountNames(all), accountNames(paged)) || pages != 3 {
		t.Errorf("pages of 2: %v in %d pages, want %v in 3", accountNames(paged), pages, accountNames(all))
	}
	child := f.text(`SELECT id::text FROM accounts.sites WHERE NOT is_main`)
	for query, want := range map[string][]string{
		"kind=organization":                                          {"Acme Team"},
		"kind=personal&site_id=" + f.siteID():                        {"Zed", "Alice Liddell", accountNames(all)[4]},
		"tier_id=" + f.special:                                       {"Alice Liddell"},
		"tier_id=" + f.special + "&kind=organization":                nil,
		"site_id=" + f.siteID() + "&search=al":                       {"Alice Liddell"},
		"site_id=" + accounts.SiteID(uuid.MustParse(child)).TypeID(): {"Alien"},
		"site_id=site_00000000000000000000000000":                    nil,
		"search=acme": {"Acme Team"},
		"search=bob":  {"Zed"},
		"search=al":   {"Alien", "Alice Liddell"},
		"search=%25":  nil,
		"search=lien": nil,
	} {
		got, _ := f.accountPages(f.s, query)
		if names := accountNames(got); !slices.Equal(want, names) {
			t.Errorf("%s: %v, want %v", query, names, want)
		}
	}
	for _, query := range []string{"cursor=nonsense", "cursor=user_00000000000000000000000000", "limit=0", "limit=201", "kind=team", "tier_id=nonsense", "search=", "site_id=nonsense"} {
		expectAdmin(t, "listAccounts?"+query, f.do(http.MethodGet, "/accounts?"+query, "", as(f.s)), http.StatusBadRequest, codeInvalidRequest)
	}
}
