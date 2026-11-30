package payments

import (
	"context"
	"errors"
	"fmt"
	"uuid"

	"axiom/internal/platform/pg"
)

// ErrPendingOrders is an account that is being deactivated while one of its top-ups still waits for payment: the
// money could arrive after the balance is forfeited, so the owner cancels it or lets it expire first.
var ErrPendingOrders = errors.New("payments: the account has a top-up waiting for payment")

// PendingOrders counts the account's top-ups that wait for payment, for the page that warns before a deactivation.
func PendingOrders(ctx context.Context, tx pg.Tx, account uuid.UUID) (int64, error) {
	counts, err := queries.OrderCounts(ctx, tx, OrderCountsParams{AccountID: account})
	if err != nil {
		return 0, fmt.Errorf("payments: read the account's order counts: %w", err)
	}
	return counts.Pending, nil
}

// RefuseOpenOrders is the payments step of a deactivation in tx: it takes the account's order lock, which placing an
// order takes too and which holds to the commit, so no order is placed while the account closes, and refuses an order
// that still waits for payment (ErrPendingOrders). A payment of an expired or cancelled order that arrives later is
// refused by billing and held for review (docs/domains/payments.md「回调与到账」).
func RefuseOpenOrders(ctx context.Context, tx pg.Tx, account uuid.UUID) error {
	if err := queries.LockAccountOrders(ctx, tx, accountKey(account)); err != nil {
		return fmt.Errorf("payments: lock the account's orders: %w", err)
	}
	n, err := PendingOrders(ctx, tx, account)
	if err != nil {
		return err
	}
	if n > 0 {
		return ErrPendingOrders
	}
	return nil
}
