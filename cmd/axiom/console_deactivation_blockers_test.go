package main

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
	"uuid"

	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
)

// TestConsoleDeactivationBlockers: what the personal account's scope cannot see still blocks the deactivation: an
// enabled site the account operates, and a membership of an organization account. The preview names it, the request is
// refused with 409, and nothing is forfeited.
func TestConsoleDeactivationBlockers(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name  string
		setUp func(account, user, site uuid.UUID) []string
		want  consoleapi.DeactivationBlocker
	}{
		{"an enabled sub-site", func(account, _, site uuid.UUID) []string {
			child, tier := uuid.NewV7(), uuid.NewV7()
			return []string{
				fmt.Sprintf(`INSERT INTO accounts.sites (id,parent_site_id,owner_account_id,name,status,key_prefix,registration,default_tier_id)
					VALUES ('%s','%s','%s','Child','active','sk-child-','closed','%s')`, child, site, account, tier),
				fmt.Sprintf(`INSERT INTO accounts.tiers(id,site_id,name) VALUES ('%s','%s','Child')`, tier, child),
			}
		}, consoleapi.DeactivationBlocker("owns_site")},
		{"an organization membership", func(account, user, site uuid.UUID) []string {
			org := uuid.NewV7()
			return []string{
				fmt.Sprintf(`INSERT INTO accounts.accounts(id,site_id,kind,name,status,tier_id)
					SELECT '%s',site_id,'organization','Team','active',tier_id FROM accounts.accounts WHERE id = '%s'`, org, account),
				fmt.Sprintf(`INSERT INTO accounts.members(site_id,account_id,account_kind,user_id,user_account_id,role_id)
					SELECT '%s','%s','organization','%s','%s',id FROM accounts.roles WHERE builtin ORDER BY name LIMIT 1`,
					site, org, user, account),
			}
		}, consoleapi.DeactivationBlocker("team")},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := passwordConsole(t)
			s := f.owner()
			account := f.gift(s, 1_000)
			_, site := f.account(s)
			f.run(append(append([]string{"BEGIN"}, c.setUp(account, f.ownerUser(account), site)...), "COMMIT")...)
			if preview := f.deactivation(s); !slices.Contains(preview.Blockers, c.want) {
				t.Fatalf("blockers %v, want %s", preview.Blockers, c.want)
			}
			expect(t, "deactivate", f.do(http.MethodPost, "/account/deactivation", deactivationBody(ownerEmail, ownerPassword, "1000"), as(s)),
				http.StatusConflict, consoleapi.ErrorCodeConflict)
			expect(t, "still signed in", f.do(http.MethodGet, "/session", "", as(s)), http.StatusOK, "")
		})
	}
}

// ownerUser is the user whose personal account account is.
func (f consoleFixture) ownerUser(account uuid.UUID) uuid.UUID {
	f.t.Helper()
	var user uuid.UUID
	if err := f.db.Tx(f.t.Context(), pg.PlatformScope(), func(tx pg.Tx) error {
		return tx.QueryRow(f.t.Context(), `SELECT id FROM accounts.users WHERE account_id = $1`, account).Scan(&user)
	}); err != nil {
		f.t.Fatal(err)
	}
	return user
}
