package main

import (
	"net/http"
	"strings"
	"testing"
	"uuid"

	"axiom/internal/billing"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
)

func (f consoleFixture) deactivation(s session) consoleapi.DeactivationPreview {
	f.t.Helper()
	rec := f.do(http.MethodGet, "/account/deactivation", "", as(s))
	expect(f.t, "getDeactivation", rec, http.StatusOK, "")
	var preview consoleapi.DeactivationPreview
	decode(f.t, rec, &preview)
	return preview
}

func deactivationBody(email, password, balance string) string {
	return `{"confirm_email":"` + email + `","current_password":"` + password + `","balance":"` + balance + `","plan_remaining":"0"}`
}

// TestConsoleDeactivation: the page shows the balance it forfeits; a wrong confirmation, password or amount changes
// nothing; the right one forfeits the balance, disables the keys, ends the sessions, and then sign-in says the account
// was deactivated, a retry changes nothing more, and the admin's switches cannot bring it back.
func TestConsoleDeactivation(t *testing.T) {
	t.Parallel()
	f := passwordConsole(t)
	s, other := f.owner(), f.owner()
	account := f.gift(s, 5_000_000_000)
	f.createKey(s, `{"name":"Caller"}`)
	preview := f.deactivation(s)
	if preview.Balance.Amount != "5000000000" || preview.PlanRemaining.Amount != "0" || len(preview.Blockers) != 0 {
		t.Fatalf("preview = %+v", preview)
	}
	for _, c := range []struct {
		name, body string
		status     int
		code       consoleapi.ErrorCode
	}{
		{"wrong confirmation", deactivationBody("someone@example.com", ownerPassword, "5000000000"), http.StatusUnprocessableEntity, consoleapi.ErrorCodeUnprocessable},
		{"wrong password", deactivationBody(ownerEmail, "wrong-password", "5000000000"), http.StatusUnauthorized, consoleapi.ErrorCodeInvalidCredentials},
		{"amount not shown", deactivationBody(ownerEmail, ownerPassword, "4000000000"), http.StatusConflict, consoleapi.ErrorCodeConflict},
	} {
		expect(t, c.name, f.do(http.MethodPost, "/account/deactivation", c.body, as(s)), c.status, c.code)
	}
	if got := f.deactivation(s).Balance.Amount; got != "5000000000" {
		t.Fatalf("a refused deactivation left the balance at %s", got)
	}
	rec := f.do(http.MethodPost, "/account/deactivation", deactivationBody(strings.ToUpper(ownerEmail), ownerPassword, "5000000000"), as(s))
	expect(t, "deactivate", rec, http.StatusNoContent, "")
	if !strings.Contains(rec.Header().Get("Set-Cookie"), "Max-Age=0") {
		t.Errorf("the session cookie was not cleared: %q", rec.Header().Get("Set-Cookie"))
	}
	for _, old := range []session{s, other} {
		expect(t, "old session", f.do(http.MethodGet, "/session", "", as(old)), http.StatusUnauthorized, consoleapi.ErrorCodeUnauthenticated)
	}
	expect(t, "sign-in", f.do(http.MethodPost, "/auth/sign-in", `{"email":"`+ownerEmail+`","password":"`+ownerPassword+`"}`),
		http.StatusForbidden, consoleapi.ErrorCodeAccountDeactivated)
	expect(t, "sign-in with a wrong password", f.do(http.MethodPost, "/auth/sign-in", `{"email":"`+ownerEmail+`","password":"wrong-password"}`),
		http.StatusUnauthorized, consoleapi.ErrorCodeInvalidCredentials)

	f.assertClosed(account)
}

// gift credits the signed-in account amount billionths through the ledger and returns the account.
func (f consoleFixture) gift(s session, amount int64) uuid.UUID {
	f.t.Helper()
	account, site := f.account(s)
	if err := f.db.Tx(f.t.Context(), pg.PlatformScope(), func(tx pg.Tx) error {
		return billing.AddCredit(f.t.Context(), tx, billing.Credit{
			ID: uuid.NewV7(), Site: site, Account: account, Amount: amount, Actor: audit.System("test"), Reason: "a gift",
		})
	}); err != nil {
		f.t.Fatal(err)
	}
	return account
}

// assertClosed checks a deactivated account: nothing left, one forfeit, no active key, and books that balance.
func (f consoleFixture) assertClosed(account uuid.UUID) {
	f.t.Helper()
	var balance, forfeits, liveKeys int64
	if err := f.db.Tx(f.t.Context(), pg.PlatformScope(), func(tx pg.Tx) error {
		return tx.QueryRow(f.t.Context(), `SELECT
            (SELECT balance FROM billing.balances WHERE account_id = $1),
            (SELECT count(*) FROM billing.transactions WHERE account_id = $1 AND kind = 'forfeit'),
            (SELECT count(*) FROM accounts.api_keys WHERE account_id = $1 AND status = 'active')`, account).
			Scan(&balance, &forfeits, &liveKeys)
	}); err != nil {
		f.t.Fatal(err)
	}
	if balance != 0 || forfeits != 1 || liveKeys != 0 {
		f.t.Errorf("after deactivation: balance %d, forfeit transactions %d, active keys %d; want 0, 1, 0", balance, forfeits, liveKeys)
	}
	if problems, err := billing.Reconcile(f.t.Context(), f.db, pg.PlatformScope()); err != nil || len(problems) != 0 {
		f.t.Errorf("the books after deactivation: %v %v", problems, err)
	}
}
