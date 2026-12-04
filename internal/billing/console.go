package billing

import (
	"context"
	"fmt"
	"math/big"
	"uuid"

	"axiom/internal/platform/pg"
)

// BalanceView is an account's money as the console shows it, in billionths of a credit: what a call is admitted by.
// Available is Balance less Reserved and Frozen; a call is admitted while Available less Floor covers its reservation.
type BalanceView struct {
	Balance, Reserved, Frozen, Floor int64
	SpentThisMonth                   int64
}

// Available is exact even when reservations, freezes and debt together exceed a signed ledger amount.
func (v BalanceView) Available() *big.Int {
	left := new(big.Int).Sub(big.NewInt(v.Balance), big.NewInt(v.Reserved))
	return left.Sub(left, big.NewInt(v.Frozen))
}

// ReadBalance is account's money, read in tx, which must hold the account's scope. workspaces are the account's
// workspaces, whose counters the month's spending is summed from. An account with no balance row has nothing.
func ReadBalance(ctx context.Context, tx pg.Tx, account uuid.UUID, workspaces []uuid.UUID) (BalanceView, error) {
	rows, err := queries.ReadBalance(ctx, tx, account)
	if err != nil {
		return BalanceView{}, fmt.Errorf("billing: read the balance: %w", err)
	}
	var view BalanceView
	if len(rows) > 0 {
		view = BalanceView{Balance: rows[0].Balance, Reserved: rows[0].Reserved, Floor: rows[0].Floor, Frozen: rows[0].Frozen}
	}
	if view.SpentThisMonth, err = queries.SpentThisMonth(ctx, tx, workspaces); err != nil {
		return BalanceView{}, fmt.Errorf("billing: read the month's spending: %w", err)
	}
	return view, nil
}

// AccountMoney is what an admin list shows of an account's money, in billionths of a credit, as BalanceView counts it.
type AccountMoney struct {
	Balance, SpentThisMonth int64
}

// ReadAccountsMoney is the balance and month's spending of each of accounts in one statement, read in tx, whose scope
// must see them all. workspaces are all the accounts' workspaces, which the spending is summed from as ReadBalance
// sums one account's. An account with no balance row has nothing.
func ReadAccountsMoney(ctx context.Context, tx pg.Tx, accounts, workspaces []uuid.UUID) (map[uuid.UUID]AccountMoney, error) {
	rows, err := queries.AccountsMoney(ctx, tx, AccountsMoneyParams{Accounts: accounts, Subjects: workspaces})
	if err != nil {
		return nil, fmt.Errorf("billing: read the money of accounts: %w", err)
	}
	money := make(map[uuid.UUID]AccountMoney, len(rows))
	for _, r := range rows {
		money[r.AccountID] = AccountMoney{Balance: r.Balance, SpentThisMonth: r.Spent}
	}
	return money, nil
}

// KeyWindow is a key with a spend limit and how often the limit starts over.
type KeyWindow struct {
	Key   uuid.UUID
	Reset Reset
}

// KeysUsed is what each key has spent and holds reserved in the window of its own reset that holds today, which a
// limit is checked against at admission, read in tx under the account's scope in one statement.
func KeysUsed(ctx context.Context, tx pg.Tx, keys []KeyWindow) (map[uuid.UUID]int64, error) {
	ids, resets := make([]uuid.UUID, len(keys)), make([]string, len(keys))
	for i, k := range keys {
		ids[i], resets[i] = k.Key, string(k.Reset)
	}
	rows, err := queries.ReadKeysUsed(ctx, tx, ReadKeysUsedParams{Keys: ids, Resets: resets})
	if err != nil {
		return nil, fmt.Errorf("billing: read what keys have used: %w", err)
	}
	used := make(map[uuid.UUID]int64, len(rows))
	for _, r := range rows {
		used[r.KeyID] = r.Used
	}
	return used, nil
}
