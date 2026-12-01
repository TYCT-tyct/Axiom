package main

import (
	"fmt"
	"testing"
	"uuid"

	"axiom/internal/platform/pg"
)

// TestDeactivationBlockersOnlyAnswerTheOwnAccount: the lookup reads past row-level security, so it answers only for the
// account the transaction's scope holds and that account's own user; asked about another tenant it returns no row.
func TestDeactivationBlockersOnlyAnswerTheOwnAccount(t *testing.T) {
	t.Parallel()
	f := passwordConsole(t)
	s := f.owner()
	account, site := f.account(s)
	user := f.ownerUser(account)
	child, tier := uuid.NewV7(), uuid.NewV7()
	f.run("BEGIN",
		fmt.Sprintf(`INSERT INTO accounts.sites (id,parent_site_id,owner_account_id,name,status,key_prefix,registration,default_tier_id)
			VALUES ('%s','%s','%s','Child','active','sk-child-','closed','%s')`, child, site, account, tier),
		fmt.Sprintf(`INSERT INTO accounts.tiers(id,site_id,name) VALUES ('%s','%s','Child')`, tier, child), "COMMIT")
	stranger := uuid.NewV7()
	for _, c := range []struct {
		name                 string
		scope, user, account uuid.UUID
		answers              bool
	}{
		{"the own account", account, user, account, true},
		{"another account's scope", stranger, user, account, false},
		{"another user of the own account", account, stranger, account, false},
	} {
		var rows int
		var owns bool
		if err := f.db.Tx(t.Context(), pg.NewScope(false, nil, []uuid.UUID{c.scope}), func(tx pg.Tx) error {
			return tx.QueryRow(t.Context(),
				`SELECT count(*), coalesce(bool_or(owns_site), false) FROM accounts.deactivation_blockers($1, $2)`,
				c.user, c.account).Scan(&rows, &owns)
		}); err != nil {
			t.Fatal(err)
		}
		if got := rows == 1 && owns; got != c.answers || (!c.answers && rows != 0) {
			t.Errorf("%s: %d rows, owns a site %v; want an answer %v", c.name, rows, owns, c.answers)
		}
	}
}
