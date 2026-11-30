package billing

import (
	"context"
	"errors"
	"fmt"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// The money of an account its owner deactivates (docs/domains/billing.md「账本」「注销作废」): what is left is forfeited,
// not refunded and not deleted, by a ledger transaction keyed by the account, so the books still balance and the
// account's history still sums to its balance. Once that transaction exists the account is closed: no credit lands in
// it again.

// ErrAccountClosed is money sent into an account whose balance was forfeited on its deactivation. A payment that
// arrives then is held for a person (payments' review), never credited silently.
var ErrAccountClosed = errors.New("billing: the account is closed")

// ErrFundsInFlight is a forfeiture while a reservation is pending or a refund is frozen: either would still move the
// balance after it, so the owner waits for them to end.
var ErrFundsInFlight = errors.New("billing: the account has a reservation or a refund in flight")

// ErrFundsChanged is a forfeiture of figures the owner did not see: the balance or the plan moved since they were read.
var ErrFundsChanged = errors.New("billing: the account's funds changed since they were shown")

// Holdings is what an account holds that its deactivation forfeits, in billionths of a credit of its site's currency.
type Holdings struct {
	Balance int64 // the wallet balance; negative is a debt, which stays on the books
	// Plan is what the owner could still spend of the subscription in force: the room of its windows that have not
	// ended, since an ended window lapsed (docs/domains/billing.md「订阅套餐」). It falls when a window passes, so a
	// confirmation from before the rollover is refused.
	Plan int64
	// InFlight is any pending reservation, of any amount and any funding, or credit frozen for a refund: either can still
	// move the account's money after a forfeiture, so nothing can be forfeited yet.
	InFlight bool
}

// Forfeited is the part of the balance a forfeiture takes: a debt is not forfeited, it stays owed.
func (f Holdings) Forfeited() int64 { return max(f.Balance, 0) }

// AccountHoldings reads f for the account without a lock, for the page that shows it before the owner confirms. It is
// the same reading Forfeit makes under the lock.
func AccountHoldings(ctx context.Context, tx pg.Tx, account uuid.UUID) (Holdings, error) {
	rows, err := queries.ReadBalance(ctx, tx, account)
	if err != nil {
		return Holdings{}, fmt.Errorf("billing: read the balance: %w", err)
	}
	if len(rows) == 0 {
		return Holdings{}, errNoBalance
	}
	return holdingsOf(ctx, tx, account, rows[0].Balance)
}

// holdingsOf adds the plan the owner could still spend and whether anything is in flight to the balance read.
func holdingsOf(ctx context.Context, tx pg.Tx, account uuid.UUID, balance int64) (Holdings, error) {
	f := Holdings{Balance: balance}
	var err error
	if f.InFlight, err = queries.AccountInFlight(ctx, tx, account); err != nil {
		return Holdings{}, fmt.Errorf("billing: read what is in flight: %w", err)
	}
	if f.Plan, err = queries.ClaimablePlan(ctx, tx, account); err != nil {
		return Holdings{}, fmt.Errorf("billing: read the plan left: %w", err)
	}
	return f, nil
}

// Forfeit closes the account in tx, which must be in a scope that holds it, under its balance row lock: it posts the
// forfeit transaction (user balance → credit_expired, the positive balance only), expires the subscription in force and
// writes off what is left of it, and records the audit entry. seen is what the owner was shown; any difference is
// ErrFundsChanged and anything in flight ErrFundsInFlight, both before a write. A second forfeiture of the account is
// ErrAccountClosed and writes nothing.
//
// A reservation admitted before the lock and not yet written waits for the lock and then finds a balance of 0: only an
// account whose floor is below 0 can still reserve, and that reservation's settlement is a debt the books keep.
func Forfeit(ctx context.Context, tx pg.Tx, site, account uuid.UUID, seen Holdings, actor audit.Actor) (Holdings, error) {
	locked, err := lockOpenAccount(ctx, tx, account)
	if err != nil {
		return Holdings{}, err
	}
	f, err := holdingsOf(ctx, tx, account, locked.Balance)
	switch {
	case err != nil:
		return Holdings{}, err
	case f.InFlight:
		return f, ErrFundsInFlight
	case f.Balance != seen.Balance || f.Plan != seen.Plan:
		return f, ErrFundsChanged
	}
	w := f.Forfeited()
	if _, err := post(ctx, tx, event{site: site, account: account, kind: "forfeit", request: account},
		line{bookUserBalance, w, siteCredits}, line{bookCreditExpired, -w, siteCredits}); err != nil {
		return Holdings{}, err
	}
	if err := forfeitSubscription(ctx, tx, account); err != nil {
		return Holdings{}, err
	}
	return f, audit.Record(ctx, tx, audit.Event{
		Actor: actor, Action: "credit.forfeit",
		Target: audit.Target{Module: "billing", Kind: "account", ID: account.String(), Site: site, Account: account},
		Detail: map[string]any{"balance": f.Balance, "forfeited": w, "plan": f.Plan},
	})
}

// forfeitSubscription ends the subscription in force now and lapses what is left of it, as its expiry would.
func forfeitSubscription(ctx context.Context, tx pg.Tx, account uuid.UUID) error {
	sub, err := readActiveSubscription(ctx, tx, account)
	if errors.Is(err, pg.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := expireTerm(ctx, tx, sub); err != nil {
		return err
	}
	sub.State = "expired"
	return writeOffSubscription(ctx, tx, sub)
}

// lockOpenAccount locks the account's balance row and refuses an account whose balance was forfeited.
func lockOpenAccount(ctx context.Context, tx pg.Tx, account uuid.UUID) (LockBalanceRow, error) {
	row, err := lockAccount(ctx, tx, account)
	if err != nil {
		return row, err
	}
	closed, err := queries.AccountForfeited(ctx, tx, account)
	if err != nil {
		return row, fmt.Errorf("billing: read whether the account is closed: %w", err)
	}
	if closed {
		return row, ErrAccountClosed
	}
	return row, nil
}
