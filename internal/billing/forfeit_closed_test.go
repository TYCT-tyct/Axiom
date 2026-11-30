package billing

import (
	"errors"
	"testing"
	"uuid"

	"axiom/internal/catalog"
	"axiom/internal/suppliers"
)

// TestNothingRestoresAClosedWallet: after a forfeiture, money that would come back to the user is forfeited too: a
// correction that lowers an estimated charge, and a chargeback the platform won. The wallet stays at 0, the books
// balance, the allocation replays, the forfeit income takes the amount and a signal says it arrived.
func TestNothingRestoresAClosedWallet(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name          string
		setUp         func(b *bank) func() error // what happens before the forfeiture; the step it returns comes after
		wantForfeited int64
	}{
		{"a lower actual cost", func(b *bank) func() error {
			h := b.holdOn(b.exact, 100)
			b.settleWith(h, outcome(Committed, FinishStop, used(t, 100, 0, 0, in, catalog.ItemOutput, webSearch)))
			return func() error {
				_, err := (&corrector{db: b.app, scope: b.platform}).correct(t.Context(), suppliers.ChargeEvent{
					ID: uuid.NewV7(), Request: h.id, AttemptSeq: 1, CostFlag: suppliers.CostComplete.String(), Revision: 1,
					Usage: usageOf(t, map[catalog.Item]int64{in: 50}), Reported: 1<<in | 1<<catalog.ItemOutput | 1<<webSearch,
				})
				return err
			}
		}, 900 + 50},
		{"a lower actual cost on the plan", func(b *bank) func() error {
			b.subscribe(b.makePlan(300, 3600), uuid.NewV7())
			h := b.holdOn(b.exact, 100)
			b.settleWith(h, outcome(Committed, FinishStop, used(t, 100, 0, 0, in, catalog.ItemOutput, webSearch)))
			return func() error {
				_, err := (&corrector{db: b.app, scope: b.platform}).correct(t.Context(), suppliers.ChargeEvent{
					ID: uuid.NewV7(), Request: h.id, AttemptSeq: 1, CostFlag: suppliers.CostComplete.String(), Revision: 1,
					Usage: usageOf(t, map[catalog.Item]int64{in: 50}), Reported: 1<<in | 1<<catalog.ItemOutput | 1<<webSearch,
				})
				return err
			}
		}, 1000 + 200 + 50},
		{"a won chargeback", func(b *bank) func() error {
			p := b.paidBatch(500, 500)
			amounts, err := b.chargeback(p.ID, 500)
			if err != nil {
				t.Fatal(err)
			}
			return func() error { return b.reverseChargeback(amounts) }
		}, 1000 + 500},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			b := newBank(t, 1000, 0, fallbackBankConfig).registerTenant()
			after := c.setUp(b)
			if err := b.forfeit(b.holdings()); err != nil {
				t.Fatal(err)
			}
			if err := after(); err != nil {
				t.Fatal(err)
			}
			b.nothingCameBack(c.wantForfeited)
		})
	}
}

// nothingCameBack checks a closed account after money meant for it arrived: an empty wallet, the forfeit income holding
// forfeited, one signal, balanced books and a replay that agrees.
func (b *bank) nothingCameBack(forfeited int64) {
	b.t.Helper()
	if got := b.balanceOf(b.admitted.Account); got != 0 {
		b.t.Errorf("the closed wallet holds %d, want 0", got)
	}
	if got := b.forfeited(); got != forfeited {
		b.t.Errorf("forfeited %d, want %d", got, forfeited)
	}
	if n := b.count(`SELECT count(*) FROM platform.alert_signals WHERE body::text LIKE '%billing.closed_account_credit%'`); n != 1 {
		b.t.Errorf("%d closed-account signals, want 1", n)
	}
	b.balanced()
	b.replayed(b.admitted.Account)
}

// TestForfeitWaitsForEveryCall: a pending call blocks the forfeiture whatever it holds: nothing, or a window of a plan
// whose term has ended.
func TestForfeitWaitsForEveryCall(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name  string
		setUp func(b *bank)
	}{
		{"a call holding nothing", func(b *bank) {
			b.holdOn(b.exact, 100)
			b.sql("UPDATE billing.reservations SET amount = 0", "UPDATE billing.balances SET reserved = 0",
				"UPDATE billing.spend SET reserved = 0")
		}},
		{"a call on an expired plan", func(b *bank) {
			b.subscribe(b.makePlan(300, 3600), uuid.NewV7())
			b.holdOn(b.exact, 100)
			b.sql("UPDATE billing.subscriptions SET state = 'expired'")
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			b := newBank(t, 200, 0, Config{}).registerTenant()
			c.setUp(b)
			seen := b.holdings()
			if !seen.InFlight {
				t.Fatalf("holdings %+v, want the call in flight", seen)
			}
			if err := b.forfeit(seen); !errors.Is(err, ErrFundsInFlight) {
				t.Fatalf("forfeit = %v, want ErrFundsInFlight", err)
			}
		})
	}
}

// TestPlanForfeitFollowsTheWindows: what the owner confirms is the plan credit they could still use; when a window
// passes unused it lapses, the figure falls, and the confirmation of the old figure is refused.
func TestPlanForfeitFollowsTheWindows(t *testing.T) {
	t.Parallel()
	b := newBank(t, 0, 0, Config{}).registerTenant()
	b.subscribe(b.makePlan(100, 3*3600), uuid.NewV7())
	before := b.holdings()
	if before.Plan != 300 {
		t.Fatalf("plan %d, want 300 across three windows", before.Plan)
	}
	b.sql("UPDATE billing.subscription_windows SET starts_at = starts_at - interval '1 hour', ends_at = ends_at - interval '1 hour'",
		"UPDATE billing.subscriptions SET starts_at = starts_at - interval '1 hour', ends_at = ends_at - interval '1 hour'")
	if got := b.holdings().Plan; got != 200 {
		t.Fatalf("plan %d after a window passed, want 200", got)
	}
	if err := b.forfeit(before); !errors.Is(err, ErrFundsChanged) {
		t.Fatalf("forfeit of the figure before the window passed = %v, want ErrFundsChanged", err)
	}
	if err := b.forfeit(b.holdings()); err != nil {
		t.Fatal(err)
	}
	b.balanced()
}
