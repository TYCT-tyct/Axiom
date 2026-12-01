package main

import (
	"context"
	"time"

	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
	"axiom/internal/routing"
)

// The account's failover setting (docs/domains/routing.md「账户的失败换线路」): read and replaced whole at the version
// the page read, as the account's default preset is.

func (c consoleAPI) GetRoutingFailover(ctx context.Context, _ consoleapi.GetRoutingFailoverRequestObject) (consoleapi.GetRoutingFailoverResponseObject, error) {
	cl := callOf(ctx)
	var f routing.StoredFailover
	err := c.db.ReadTx(ctx, cl.scope, func(tx pg.Tx) (err error) {
		f, err = routing.ReadFailover(ctx, tx, accountLayer(cl).Account)
		return err
	})
	return consoleapi.GetRoutingFailover200JSONResponse(failoverBody(f)), err
}

func (c consoleAPI) SetRoutingFailover(ctx context.Context, r consoleapi.SetRoutingFailoverRequestObject) (consoleapi.SetRoutingFailoverResponseObject, error) {
	cl := callOf(ctx)
	layer := accountLayer(cl)
	want := routing.Failover{Off: !r.Body.Fallbacks}
	if r.Body.TimeoutSeconds != nil {
		want.Timeout = time.Duration(*r.Body.TimeoutSeconds) * time.Second
	}
	var f routing.StoredFailover
	err := c.db.Tx(ctx, cl.scope, func(tx pg.Tx) (err error) {
		f, err = routing.SetFailover(ctx, tx, actor(ctx), layer.Site, routing.FailoverRule{Account: layer.Account, Failover: want}, r.Body.Version, "")
		return err
	})
	return consoleapi.SetRoutingFailover200JSONResponse(failoverBody(f)), err
}

func failoverBody(f routing.StoredFailover) consoleapi.RoutingFailover {
	body := consoleapi.RoutingFailover{Fallbacks: !f.Off, Version: f.Version}
	if f.Timeout != 0 {
		seconds := int(f.Timeout / time.Second)
		body.TimeoutSeconds = &seconds
	}
	return body
}
