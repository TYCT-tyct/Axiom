package main

import (
	"context"

	"axiom/internal/accounts"
	"axiom/internal/platform/adminapi"
	"axiom/internal/platform/pg"
	"axiom/internal/routing"
)

// ListAccountKeys lists an account's keys for a support page: read-only, newest first, and nothing of the key's
// secret, which is not stored.
func (a adminAPI) ListAccountKeys(ctx context.Context, request adminapi.ListAccountKeysRequestObject) (adminapi.ListAccountKeysResponseObject, error) {
	id, err := accountID(request.AccountId)
	if err != nil {
		return nil, err
	}
	q := accounts.KeyQuery{Limit: pageSize(request.Params.Limit)}
	if c := request.Params.Cursor; c != nil {
		if q.After, err = accounts.ParseKeyID(*c); err != nil {
			return nil, invalidField("cursor", "not a cursor this API gave out")
		}
	}
	var keys []accounts.Key
	var more bool
	if err := a.db.ReadTx(ctx, callOf(ctx).scope, func(tx pg.Tx) error {
		if _, err := a.accounts.Account(ctx, tx, id); err != nil {
			return err
		}
		keys, more, err = a.accounts.ListKeys(ctx, tx, id, q)
		return err
	}); err != nil {
		return nil, err
	}
	list := adminapi.AccountKeyList{Data: make([]adminapi.AccountKey, len(keys))}
	for i, k := range keys {
		list.Data[i] = adminapi.AccountKey{
			Id: k.ID.TypeID(), Name: k.Name, Kind: adminapi.AccountKeyKind(k.Kind), Prefix: k.Prefix, Last4: k.Last4,
			Disabled: k.Disabled, ExpiresAt: k.ExpiresAt, LastUsedAt: k.LastUsedAt, CreatedAt: k.CreatedAt,
		}
	}
	if more {
		next := keys[len(keys)-1].ID.TypeID()
		list.NextCursor = &next
	}
	return adminapi.ListAccountKeys200JSONResponse(list), nil
}

// GetAccountFailover reads what an account chose for a failed attempt.
func (a adminAPI) GetAccountFailover(ctx context.Context, request adminapi.GetAccountFailoverRequestObject) (adminapi.GetAccountFailoverResponseObject, error) {
	id, err := accountID(request.AccountId)
	if err != nil {
		return nil, err
	}
	var failover routing.StoredFailover
	if err := a.db.ReadTx(ctx, callOf(ctx).scope, func(tx pg.Tx) (err error) {
		if _, err = a.accounts.Account(ctx, tx, id); err != nil {
			return err
		}
		failover, err = routing.ReadFailover(ctx, tx, routing.AccountID(id))
		return err
	}); err != nil {
		return nil, err
	}
	body := adminapi.AccountFailover{Fallbacks: !failover.Off}
	if failover.Timeout != 0 {
		body.TimeoutSeconds = new(int(failover.Timeout.Seconds()))
	}
	return adminapi.GetAccountFailover200JSONResponse(body), nil
}
