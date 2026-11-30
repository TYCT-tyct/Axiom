package payments

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"axiom/internal/billing"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// TestDeactivationAndLatePayments: a top-up that waits for payment blocks the deactivation; once it expired, the
// account closes, and a payment of it that arrives then is held for review with nothing credited.
func TestDeactivationAndLatePayments(t *testing.T) {
	var o Order
	w := newTestWorld(t, fakePlugin{
		create: goodCheckout, verify: signedNotice,
		query: func(context.Context, string, string) (Payment, error) { return receipt(o).payment, nil },
	})
	w.waiting()
	o = w.mustPlace(yuan, "late")
	refuse := func() error {
		return w.tx(w.accountA(), func(tx pg.Tx) error { return RefuseOpenOrders(t.Context(), tx, o.AccountID) })
	}
	if err := refuse(); !errors.Is(err, ErrPendingOrders) {
		t.Fatalf("deactivation with a pending top-up = %v, want ErrPendingOrders", err)
	}
	w.endOrder(o, Expired)
	if err := refuse(); err != nil {
		t.Fatalf("deactivation after the top-up expired = %v", err)
	}
	if err := w.tx(w.p.platform, func(tx pg.Tx) error {
		_, err := billing.Forfeit(t.Context(), tx, o.SiteID, o.AccountID, billing.Holdings{}, audit.System("payments.test"))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if r := w.callback(o.MerchantID, http.MethodGet, callbackValues(o)); r.Code != http.StatusOK {
		t.Fatal(r.Code, r.Body)
	}
	if state, _, _ := w.stored(o.ID); state != string(Review) {
		t.Errorf("the late payment left the order %s, want review", state)
	}
	w.assertCredit(o, 0)
	if n := w.count(w.p.platform, "SELECT count(*) FROM payments.discrepancies WHERE kind = 'account_closed' AND order_id = $1", o.ID); n != 1 {
		t.Errorf("%d account_closed discrepancies, want 1", n)
	}
}
