package main

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"uuid"

	"axiom/internal/accounts"
	"axiom/internal/billing"
	"axiom/internal/payments"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
)

// Deactivation (docs/domains/accounts.md「停用与注销」): accounts proves the user and disables everything it holds;
// in the same transaction this file's closeFunds has payments, billing and suppliers end what they hold for the account.

// GetDeactivation reads what deactivating would forfeit and what blocks it.
func (c consoleAPI) GetDeactivation(ctx context.Context, _ consoleapi.GetDeactivationRequestObject) (consoleapi.GetDeactivationResponseObject, error) {
	cl := callOf(ctx)
	var held billing.Holdings
	var pending int64
	blockers, err := c.accounts.DeactivationBlockers(ctx, cl.principal, func(ctx context.Context, tx pg.Tx, _, account uuid.UUID) (err error) {
		if held, err = billing.AccountHoldings(ctx, tx, account); err != nil {
			return err
		}
		pending, err = payments.PendingOrders(ctx, tx, account)
		return err
	})
	if err != nil {
		return nil, err
	}
	body := consoleapi.DeactivationPreview{Blockers: make([]consoleapi.DeactivationBlocker, 0, len(blockers)+2)}
	for _, b := range blockers {
		body.Blockers = append(body.Blockers, consoleapi.DeactivationBlocker(b))
	}
	if pending > 0 {
		body.Blockers = append(body.Blockers, consoleapi.PendingOrders)
	}
	if held.InFlight {
		body.Blockers = append(body.Blockers, consoleapi.InFlight)
	}
	body.Balance = moneyOf(held.Balance, cl.site.Currency)
	body.PlanRemaining = moneyOf(held.Plan, cl.site.Currency)
	return consoleapi.GetDeactivation200JSONResponse(body), nil
}

// DeactivateAccount closes the account for good and clears the session cookie.
func (c consoleAPI) DeactivateAccount(ctx context.Context, r consoleapi.DeactivateAccountRequestObject) (consoleapi.DeactivateAccountResponseObject, error) {
	cl := callOf(ctx)
	seen, err := seenHoldings(r.Body)
	if err != nil {
		return nil, err
	}
	actor := audit.User(uuid.UUID(cl.principal.UserID()))
	code := ""
	if r.Body.Code != nil {
		code = *r.Body.Code
	}
	err = c.accounts.Deactivate(ctx, cl.principal, accounts.Deactivation{
		Confirm: r.Body.ConfirmEmail, Password: r.Body.CurrentPassword, Code: code,
	}, func(ctx context.Context, tx pg.Tx, site, account uuid.UUID) error {
		return c.closeFunds(ctx, tx, site, account, seen, actor)
	})
	if err != nil {
		return nil, deactivationRefusal(err)
	}
	cookie, err := c.accounts.ExpiredCookie(cl.r.Host)
	if err != nil {
		return nil, err
	}
	return consoleapi.DeactivateAccount204Response{Headers: consoleapi.DeactivateAccount204ResponseHeaders{SetCookie: cookie.String()}}, nil
}

// closeFunds is what the modules above accounts end, in the deactivation's transaction: no top-up may still be paid
// into the account, the money is forfeited against what the user saw, and the provider keys are erased.
func (c consoleAPI) closeFunds(ctx context.Context, tx pg.Tx, site, account uuid.UUID, seen billing.Holdings, actor audit.Actor) error {
	if err := payments.RefuseOpenOrders(ctx, tx, account); err != nil {
		return err
	}
	if _, err := billing.Forfeit(ctx, tx, site, account, seen, actor); err != nil {
		return err
	}
	keys, err := c.suppliers.ListByok(ctx, tx, site, account)
	if err != nil {
		return err
	}
	for _, k := range keys {
		if err := c.suppliers.RemoveByok(ctx, tx, site, account, k.ID, actor); err != nil {
			return err
		}
	}
	return nil
}

// seenHoldings reads the amounts the page showed; the contract's patterns already hold them to integers.
func seenHoldings(b *consoleapi.DeactivationRequest) (billing.Holdings, error) {
	balance, err := strconv.ParseInt(b.Balance, 10, 64)
	if err != nil {
		return billing.Holdings{}, invalidField("/balance", "must be an amount that fits 64 bits")
	}
	plan, err := strconv.ParseInt(b.PlanRemaining, 10, 64)
	if err != nil {
		return billing.Holdings{}, invalidField("/plan_remaining", "must be an amount that fits 64 bits")
	}
	return billing.Holdings{Balance: balance, Plan: plan}, nil
}

// deactivationRefusal answers what keeps the deactivation from going through now with 409: the page reads the figures
// and blockers again and shows them.
func deactivationRefusal(err error) error {
	conflict := func(message string) error {
		return &apiError{status: http.StatusConflict, code: codeConflict, message: message}
	}
	if blocked, ok := errors.AsType[*accounts.DeactivationBlocked](err); ok {
		return conflict("the account cannot be deactivated yet: " + string(blocked.Reason))
	}
	switch {
	case errors.Is(err, billing.ErrFundsChanged):
		return conflict("the balance or the plan changed since it was shown; read it again")
	case errors.Is(err, billing.ErrFundsInFlight):
		return conflict("a call is still being charged or a refund is being processed; try again shortly")
	case errors.Is(err, payments.ErrPendingOrders):
		return conflict("a top-up waits for payment; cancel it or let it expire first")
	case errors.Is(err, billing.ErrAccountClosed):
		return failure(accounts.ErrAccountDeactivated)
	}
	return err
}
