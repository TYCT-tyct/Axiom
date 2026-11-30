package billing

import (
	"errors"
	"testing"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// registerTenant makes the bank's account a tenant the audit log knows, as opening an account does: the forfeit's audit
// entry names it.
func (b *bank) registerTenant() *bank {
	b.t.Helper()
	b.sql(`INSERT INTO platform.tenants VALUES ('` + b.admitted.Site.String() + `', '` + b.admitted.Site.String() + `'), ('` +
		b.admitted.Site.String() + `', '` + b.admitted.Account.String() + `') ON CONFLICT DO NOTHING`)
	return b
}

func (b *bank) holdings() Holdings {
	b.t.Helper()
	var h Holdings
	if err := b.app.Tx(b.t.Context(), b.admitted.Scope, func(tx pg.Tx) (err error) {
		h, err = AccountHoldings(b.t.Context(), tx, b.admitted.Account)
		return err
	}); err != nil {
		b.t.Fatal(err)
	}
	return h
}

func (b *bank) forfeit(seen Holdings) error {
	return b.app.Tx(b.t.Context(), b.admitted.Scope, func(tx pg.Tx) error {
		_, err := Forfeit(b.t.Context(), tx, b.admitted.Site, b.admitted.Account, seen, audit.System("billing.test"))
		return err
	})
}

// forfeited is what the account's transactions credited to the expiry book: its forfeiture, its plan's write-off and
// whatever came back after the account closed.
func (b *bank) forfeited() int64 {
	return -b.count(`SELECT coalesce(sum(e.amount), 0) FROM billing.entries e JOIN billing.transactions t ON t.id = e.transaction_id
		WHERE e.book = 'credit_expired' AND t.account_id = '` + b.admitted.Account.String() + `'`)
}

// gift credits the account in tx as a gift, which a closed account refuses.
func (b *bank) gift(tx pg.Tx, amount int64) error {
	return AddCredit(b.t.Context(), tx, Credit{
		ID: uuid.NewV7(), Site: b.admitted.Site, Account: b.admitted.Account, Amount: amount,
		Actor: audit.System("billing.test"), Reason: "test",
	})
}

type forfeitCase struct {
	name    string
	balance int64
	plan    int64
	stale   bool // the owner's figures are one credit behind
	pending bool // a call holds a reservation
	want    error
}

// TestForfeit: deactivation forfeits exactly what the owner saw, wallet and plan, through the ledger, once; refuses
// figures that moved, money still in flight, and every later credit.
func TestForfeit(t *testing.T) {
	t.Parallel()
	for _, c := range []forfeitCase{
		{name: "wallet and plan", balance: 500, plan: 300},
		{name: "nothing left", balance: 0},
		{name: "figures moved", balance: 500, stale: true, want: ErrFundsChanged},
		{name: "call in flight", balance: 500, pending: true, want: ErrFundsInFlight},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			b := newBank(t, c.balance, 0, Config{}).registerTenant()
			if err := b.forfeit(c.seen(b)); !errors.Is(err, c.want) {
				t.Fatalf("forfeit = %v, want %v", err, c.want)
			}
			b.balanced()
			b.consistent()
			if c.want != nil {
				c.unchanged(b)
				return
			}
			c.closed(b)
		})
	}
}

// seen sets the account up as the case says and returns the figures its owner was shown.
func (c forfeitCase) seen(b *bank) Holdings {
	if c.plan > 0 {
		b.subscribe(b.makePlan(c.plan, 3600), uuid.NewV7())
	}
	if c.pending {
		b.holdOn(b.exact, 100)
	}
	seen := b.holdings()
	if c.stale {
		seen.Balance--
	}
	return seen
}

func (c forfeitCase) unchanged(b *bank) {
	if got := b.balanceOf(b.admitted.Account); got != c.balance {
		b.t.Errorf("a refused forfeit moved the balance to %d", got)
	}
	if got := b.forfeited(); got != 0 {
		b.t.Errorf("a refused forfeit wrote %d off", got)
	}
}

// closed checks the account holds nothing, the books took exactly what it held, and a retry or a credit changes
// nothing.
func (c forfeitCase) closed(b *bank) {
	if got := b.holdings(); got.Balance != 0 || got.Plan != 0 {
		b.t.Errorf("after the forfeit the account holds %+v, want nothing", got)
	}
	if err := b.forfeit(Holdings{}); !errors.Is(err, ErrAccountClosed) {
		b.t.Errorf("a second forfeit = %v, want ErrAccountClosed", err)
	}
	if err := b.app.Tx(b.t.Context(), b.platform, func(tx pg.Tx) error { return b.gift(tx, 10) }); !errors.Is(err, ErrAccountClosed) {
		b.t.Errorf("a credit after the forfeit = %v, want ErrAccountClosed", err)
	}
	if got := b.forfeited(); got != c.balance+c.plan {
		b.t.Errorf("forfeited %d, want %d", got, c.balance+c.plan)
	}
	b.balanced()
}

// TestForfeitRacesACredit: whichever of a forfeit and a top-up takes the balance lock first, the other sees it: a
// credit waiting behind the forfeit is refused, and a forfeit waiting behind the credit finds figures the owner did not
// see. The order is forced by holding one transaction open until the other is blocked on the lock.
func TestForfeitRacesACredit(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name                  string
		forfeitFirst          bool
		wantForfeit, wantCred error
		wantBalance           int64
	}{
		{name: "forfeit first", forfeitFirst: true, wantCred: ErrAccountClosed, wantBalance: 0},
		{name: "credit first", wantForfeit: ErrFundsChanged, wantBalance: 550},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			b := newBank(t, 500, 0, Config{}).registerTenant()
			seen := b.holdings()
			forfeit := func(tx pg.Tx) error {
				_, err := Forfeit(t.Context(), tx, b.admitted.Site, b.admitted.Account, seen, audit.System("billing.test"))
				return err
			}
			credit := func(tx pg.Tx) error { return b.gift(tx, 50) }
			var gotForfeit, gotCredit error
			if c.forfeitFirst {
				gotCredit, gotForfeit = b.race(forfeit, credit)
			} else {
				gotForfeit, gotCredit = b.race(credit, forfeit)
			}
			if !errors.Is(gotForfeit, c.wantForfeit) || !errors.Is(gotCredit, c.wantCred) {
				t.Fatalf("forfeit = %v, credit = %v; want %v, %v", gotForfeit, gotCredit, c.wantForfeit, c.wantCred)
			}
			if got := b.balanceOf(b.admitted.Account); got != c.wantBalance {
				t.Errorf("balance %d, want %d", got, c.wantBalance)
			}
			b.balanced()
		})
	}
}

// race runs first and holds its transaction open until second is blocked on the lock first took, then lets both
// commit, and returns second's error and first's.
func (b *bank) race(first, second func(pg.Tx) error) (errSecond, errFirst error) {
	b.t.Helper()
	holding, release := make(chan struct{}), make(chan struct{})
	firstDone := make(chan error, 1)
	go func() {
		firstDone <- b.app.Tx(b.t.Context(), b.platform, func(tx pg.Tx) error {
			if err := first(tx); err != nil {
				return err
			}
			close(holding)
			<-release
			return nil
		})
	}()
	select {
	case <-holding:
	case err := <-firstDone:
		b.t.Fatalf("the first transaction: %v", err)
	}
	pid, secondDone := make(chan int, 1), make(chan error, 1)
	go func() {
		secondDone <- b.app.Tx(b.t.Context(), b.platform, func(tx pg.Tx) error {
			var backend int
			if err := tx.QueryRow(b.t.Context(), "SELECT pg_backend_pid()").Scan(&backend); err != nil {
				return err
			}
			pid <- backend
			return second(tx)
		})
	}()
	waitForLock(b.t.(*testing.T), b, <-pid)
	close(release)
	errFirst = <-firstDone
	return <-secondDone, errFirst
}

// TestForfeitAfterASettlement: a call in flight blocks the forfeit; once it settles the owner's old figures are stale,
// and the figures read again forfeit what the charge left.
func TestForfeitAfterASettlement(t *testing.T) {
	t.Parallel()
	b := newBank(t, 500, 0, Config{}).registerTenant()
	h := b.holdOn(b.exact, 100)
	before := b.holdings()
	if err := b.forfeit(before); !errors.Is(err, ErrFundsInFlight) {
		t.Fatalf("forfeit during the call = %v, want ErrFundsInFlight", err)
	}
	b.settleWith(h, outcome(Committed, FinishStop, used(t, 60, 0, 0)))
	if err := b.forfeit(before); !errors.Is(err, ErrFundsChanged) {
		t.Fatalf("forfeit of the figures before the charge = %v, want ErrFundsChanged", err)
	}
	now := b.holdings()
	if err := b.forfeit(now); err != nil {
		t.Fatal(err)
	}
	if got := b.forfeited(); got != 440 || b.balanceOf(b.admitted.Account) != 0 {
		t.Errorf("forfeited %d with balance %d, want 440 and 0", got, b.balanceOf(b.admitted.Account))
	}
	b.balanced()
	b.consistent()
}
