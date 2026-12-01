package main

import (
	"context"
	"errors"
	"math"
	"time"
	"uuid"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"axiom/internal/accounts"
	"axiom/internal/billing"
	"axiom/internal/catalog"
	"axiom/internal/platform"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
	"axiom/internal/routing"
)

// defaultPage is how many items a page holds when the request does not say (the contract's default).
const defaultPage = 50

// pageSize is the page size a request asks for.
func pageSize(limit *consoleapi.Limit) int {
	if limit == nil {
		return defaultPage
	}
	return *limit
}

// keyID reads a key's ID from a path. A malformed ID and an unknown one are the same 404.
func keyID(s string) (accounts.KeyID, error) {
	id, err := accounts.ParseKeyID(s)
	if err != nil {
		return accounts.KeyID{}, accounts.ErrKeyNotFound
	}
	return id, nil
}

type keyStats struct {
	used  int64
	daily []billing.DailySpend
}

// keysUsed reads the page's limit usage and recent settled spend in two batch queries.
func keysUsed(ctx context.Context, tx pg.Tx, keys []accounts.Key) (map[uuid.UUID]keyStats, error) {
	if len(keys) == 0 {
		return nil, nil //nolint:nilnil // an empty page has no usage to read
	}
	var windows []billing.KeyWindow
	for _, k := range keys {
		if k.SpendLimit != nil {
			windows = append(windows, billing.KeyWindow{Key: uuid.UUID(k.ID), Reset: billing.Reset(k.LimitReset)})
		}
	}
	used, err := billing.KeysUsed(ctx, tx, windows)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, len(keys))
	for i, k := range keys {
		ids[i] = uuid.UUID(k.ID)
	}
	daily, err := billing.KeyDailySpend(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	stats := make(map[uuid.UUID]keyStats, len(keys))
	for _, id := range ids {
		stats[id] = keyStats{used[id], daily[id]}
	}
	return stats, nil
}

// textOf is a query parameter's text, empty when the request did not send it: an absent filter and an empty one both
// mean every key.
func textOf(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// snapshot is the catalog the node has read, or nil when it has none: the retired-model hint is optional and the page
// shows nothing without it.
func (c consoleAPI) snapshot() *catalog.Snapshot {
	if c.catalog == nil {
		return nil
	}
	snap, err := c.catalog.Current()
	if err != nil {
		return nil
	}
	return snap
}

// retiredModels are the names among a key's restrictions that the catalog has retired: calls to them cannot succeed,
// so the page warns that the key is narrower than its owner may think.
func retiredModels(snap *catalog.Snapshot, models []string) []string {
	if snap == nil {
		return nil
	}
	var retired []string
	for _, name := range models {
		if _, err := snap.ResolvePublic(name); errors.Is(err, catalog.ErrRetired) {
			retired = append(retired, name)
		}
	}
	return retired
}

// keyBody is a key as the contract gives it. limit_remaining is what is left of the limit in its window, not below
// zero: a key that a late charge pushed past its limit has nothing left. retired_models is the hint that some of the
// key's model restrictions point at models the catalog has retired; it is absent when the node has no snapshot.
// presets are the routing presets the keys are bound to (keyPresets).
func keyBody(k accounts.Key, currency platform.Currency, used map[uuid.UUID]keyStats, presets map[uuid.UUID]routing.StoredPreset, snap *catalog.Snapshot) consoleapi.Key {
	kind := consoleapi.KeyKind(k.Kind)
	body := consoleapi.Key{
		Kind: &kind,
		Id:   k.ID.TypeID(), Name: k.Name, Prefix: k.Prefix, Last4: k.Last4, WorkspaceId: k.Workspace.TypeID(),
		CreatedAt: k.CreatedAt, ExpiresAt: k.ExpiresAt, Disabled: k.Disabled,
	}
	if k.CreatorName != "" {
		body.CreatedBy = &consoleapi.KeyCreator{UserId: k.CreatedBy.TypeID(), DisplayName: k.CreatorName}
	}
	body.LastUsedAt = k.LastUsedAt
	daily := make([]consoleapi.KeyDailySpend, 0, len(used[uuid.UUID(k.ID)].daily))
	for _, day := range used[uuid.UUID(k.ID)].daily {
		daily = append(daily, consoleapi.KeyDailySpend{Date: openapi_types.Date{Time: day.Day}, Amount: moneyOf(day.Spent, currency)})
	}
	body.DailySpend = &daily

	if k.SpendLimit != nil {
		limit, left := moneyOf(*k.SpendLimit, currency), moneyOf(max(0, *k.SpendLimit-used[uuid.UUID(k.ID)].used), currency)
		body.SpendLimit, body.LimitRemaining = &limit, &left
		if k.LimitReset != "" {
			reset := consoleapi.LimitReset(k.LimitReset)
			body.LimitReset = &reset
		}
	}
	if len(k.Models) > 0 {
		body.Models = &k.Models
		if retired := retiredModels(snap, k.Models); len(retired) > 0 {
			body.RetiredModels = &retired
		}
	}
	if len(k.IPAllow) > 0 {
		ips := make([]string, len(k.IPAllow))
		for i, p := range k.IPAllow {
			ips[i] = p.String()
		}
		body.IpAllow = &ips
	}
	keyPresetBody(&body, k, presets)
	if k.Kind == accounts.CallKey {
		body.RateRequests = intOf(k.RateRequests)
		body.AccountRateRequests, body.EffectiveRateRequests = new(k.AccountRate), new(k.EffectiveRate())
	}
	return body
}

// intOf is an optional allowance as the contract's integer.
func intOf(n *int32) *int {
	if n == nil {
		return nil
	}
	return new(int(*n))
}

// allowanceOf is the contract's optional allowance as the table's. The contract bounds it to the table's range; the
// clamp only shows the conversion cannot overflow.
func allowanceOf(n *int) *int32 {
	if n == nil {
		return nil
	}
	return new(int32(max(0, min(*n, math.MaxInt32))))
}

// keyRateRefusal is a refused allowance as the 400 naming the request field it came in, and any other error as it is.
func keyRateRefusal(err error, pointer string) error {
	if refusal, ok := errors.AsType[*accounts.KeyRateError](err); ok {
		return invalidField(pointer, refusal.Reason)
	}
	return err
}

// keyFilterEcho is the filters a page was read with, so a page can tell a node that applied them from an old node
// that ignored the parameters and returned every key.
func keyFilterEcho(q accounts.KeyQuery) *consoleapi.KeyFilterEcho {
	echo := &consoleapi.KeyFilterEcho{CreatedAfter: q.CreatedAfter, CreatedBefore: q.CreatedBefore}
	if q.Name != "" {
		echo.Name = &q.Name
	}
	if q.Prefix != "" {
		echo.Prefix = &q.Prefix
	}
	if q.Status != "" {
		status := consoleapi.KeyStatus(q.Status)
		echo.Status = &status
	}
	if q.Workspace != nil {
		ws := q.Workspace.TypeID()
		echo.WorkspaceId = &ws
	}
	if q.Kind != "" {
		kind := consoleapi.KeyFilterEchoKind(q.Kind)
		echo.Kind = &kind
	}
	return echo
}

// optionalEnum is the text of an optional enum parameter, empty when the request left it out, or the 400 for a value the
// contract does not list.
func optionalEnum[E interface {
	~string
	Valid() bool
}](value *E, field, allowed string) (string, error) {
	if value == nil {
		return "", nil
	}
	if !(*value).Valid() {
		return "", invalidField(field, "must be "+allowed)
	}
	return string(*value), nil
}

// keyQueryOf is one page's query from a request's parameters, or the 400 for a value the contract rejects.
func keyQueryOf(p consoleapi.ListKeysParams) (accounts.KeyQuery, error) {
	q := accounts.KeyQuery{
		Limit: pageSize(p.Limit),
		Name:  textOf(p.Name), Prefix: textOf(p.Prefix),
		CreatedAfter: p.CreatedAfter, CreatedBefore: p.CreatedBefore,
	}
	if q.Limit < 1 || q.Limit > 200 {
		return accounts.KeyQuery{}, invalidField("limit", "must be between 1 and 200")
	}
	var err error
	if q.Status, err = optionalEnum(p.Status, "status", "active, disabled or expired"); err != nil {
		return accounts.KeyQuery{}, err
	}
	if q.Kind, err = optionalEnum(p.Kind, "kind", "call or management"); err != nil {
		return accounts.KeyQuery{}, err
	}
	if p.Cursor != nil {
		after, err := accounts.ParseKeyID(*p.Cursor)
		if err != nil {
			return accounts.KeyQuery{}, invalidField("cursor", "not a cursor this API gave out")
		}
		q.After = after
	}
	if p.WorkspaceId != nil {
		ws, err := accounts.ParseWorkspaceID(*p.WorkspaceId)
		if err != nil {
			return accounts.KeyQuery{}, invalidField("workspace_id", "not a workspace ID")
		}
		q.Workspace = &ws
	}
	if q.CreatedAfter != nil && q.CreatedBefore != nil && !q.CreatedAfter.Before(*q.CreatedBefore) {
		return accounts.KeyQuery{}, invalidField("created_after", "must be before created_before")
	}
	return q, nil
}

// ListKeys lists the account's keys, newest first, a page at a time, narrowed by the optional filters.
func (c consoleAPI) ListKeys(ctx context.Context, request consoleapi.ListKeysRequestObject) (consoleapi.ListKeysResponseObject, error) {
	cl := callOf(ctx)
	q, err := keyQueryOf(request.Params)
	if err != nil {
		return nil, err
	}
	var keys []accounts.Key
	var used map[uuid.UUID]keyStats
	var presets map[uuid.UUID]routing.StoredPreset
	var more bool
	err = c.db.ReadTx(ctx, cl.scope, func(tx pg.Tx) (err error) {
		if keys, more, err = c.accounts.ListKeys(ctx, tx, cl.principal.AccountID(), q); err != nil {
			return err
		}
		if used, err = keysUsed(ctx, tx, keys); err != nil {
			return err
		}
		presets, err = keyPresets(ctx, tx, keys)
		return err
	})
	if err != nil {
		return nil, err
	}
	snap := c.snapshot()
	list := consoleapi.KeyList{Filters: keyFilterEcho(q), Data: make([]consoleapi.Key, len(keys))}
	for i, k := range keys {
		list.Data[i] = keyBody(k, cl.site.Currency, used, presets, snap)
	}
	if more { // the next page starts after the last key of this one
		next := keys[len(keys)-1].ID.TypeID()
		list.NextCursor = &next
	}
	return consoleapi.ListKeys200JSONResponse(list), nil
}

// authorizeManagement checks what issuing a management key takes besides api_keys.manage: the right to view keys. A
// change of a management key's expiry takes the same, since it can give an expired key its access back.
func (c consoleAPI) authorizeManagement(ctx context.Context, cl call) error {
	_, err := c.accounts.Authorize(ctx, cl.principal, accounts.ViewKeys, accounts.AccountTarget(cl.principal.AccountID()))
	return err
}

// CreateKey makes a key in the workspace the request names, or the account's default one; its text is in this response
// only.
func (c consoleAPI) CreateKey(ctx context.Context, request consoleapi.CreateKeyRequestObject) (consoleapi.CreateKeyResponseObject, error) {
	cl := callOf(ctx)
	settings, expires, err := createInput(request.Body).settings(cl.site.Currency, time.Now())
	if err != nil {
		return nil, err
	}
	var workspace *accounts.WorkspaceID // nil: the default workspace
	if request.Body.WorkspaceId != nil {
		id, err := accounts.ParseWorkspaceID(*request.Body.WorkspaceId)
		if err != nil {
			return nil, invalidField("/workspace_id", "not a workspace ID")
		}
		workspace = &id
	}
	kind := accounts.CallKey
	if request.Body.Kind != nil {
		kind = string(*request.Body.Kind)
	}
	if kind == accounts.ManagementKey {
		if expires == nil {
			return nil, invalidField("/expires_at", "management keys require an expiry")
		}
		if err := c.authorizeManagement(ctx, cl); err != nil {
			return nil, err
		}
	}
	var created accounts.CreatedKey
	var key accounts.Key
	var presets map[uuid.UUID]routing.StoredPreset
	err = c.db.Tx(ctx, cl.scope, func(tx pg.Tx) error {
		if created, err = c.accounts.CreateKey(ctx, tx, audit.User(uuid.UUID(cl.principal.UserID())), accounts.KeyRequest{
			Kind: kind, Site: cl.site.ID, Account: cl.principal.AccountID(), Workspace: workspace, CreatedBy: cl.principal.UserID(), ExpiresAt: expires, RateRequests: allowanceOf(request.Body.RateRequests), KeySettings: settings,
		}); err != nil {
			return err
		}
		if key, err = c.accounts.GetKey(ctx, tx, created.ID); err != nil {
			return err
		}
		presets, err = keyPresets(ctx, tx, []accounts.Key{key})
		return err
	})
	if err != nil {
		return nil, keyRateRefusal(err, "/rate_requests")
	}
	// A new key has used nothing, so no query is needed for its remaining limit.
	return consoleapi.CreateKey201JSONResponse{Key: keyBody(key, cl.site.Currency, nil, presets, c.snapshot()), Secret: created.Text.Reveal()}, nil
}

// GetKey reads one key.
func (c consoleAPI) GetKey(ctx context.Context, request consoleapi.GetKeyRequestObject) (consoleapi.GetKeyResponseObject, error) {
	cl := callOf(ctx)
	id, err := keyID(request.KeyId)
	if err != nil {
		return nil, err
	}
	key, used, presets, err := c.readKey(ctx, cl, func(tx pg.Tx) (accounts.Key, error) { return c.accounts.GetKey(ctx, tx, id) }, true)
	if err != nil {
		return nil, err
	}
	return consoleapi.GetKey200JSONResponse(keyBody(key, cl.site.Currency, used, presets, c.snapshot())), nil
}

// UpdateKey replaces the settings of a key, its expiry among them, in one transaction.
func (c consoleAPI) UpdateKey(ctx context.Context, request consoleapi.UpdateKeyRequestObject) (consoleapi.UpdateKeyResponseObject, error) {
	cl := callOf(ctx)
	id, err := keyID(request.KeyId)
	if err != nil {
		return nil, err
	}
	settings, expires, err := updateInput(request.Body).settings(cl.site.Currency, time.Now())
	if err != nil {
		return nil, err
	}
	actor := audit.User(uuid.UUID(cl.principal.UserID()))
	key, used, presets, err := c.readKey(ctx, cl, func(tx pg.Tx) (accounts.Key, error) {
		if err := c.saveRateWith(ctx, tx, actor, id, request.Body.RateLimit); err != nil {
			return accounts.Key{}, err
		}
		key, err := c.accounts.UpdateKey(ctx, tx, actor, id, settings)
		if err != nil {
			return accounts.Key{}, err
		}
		if key.Kind == accounts.ManagementKey && !sameExpiry(key.ExpiresAt, expires) {
			if err := c.authorizeManagement(ctx, cl); err != nil {
				return accounts.Key{}, err
			}
		}
		return c.accounts.SetKeyExpiry(ctx, tx, actor, id, expires)
	}, false)
	if err != nil {
		return nil, err
	}
	return consoleapi.UpdateKey200JSONResponse(keyBody(key, cl.site.Currency, used, presets, c.snapshot())), nil
}

// saveRateWith saves the allowance sent with a key's settings, if one was, in the settings' transaction: a refusal of
// either rolls both back, so a page that reports a failed save has changed nothing.
func (c consoleAPI) saveRateWith(ctx context.Context, tx pg.Tx, actor audit.Actor, id accounts.KeyID, rate *consoleapi.KeyRateLimit) error {
	if rate == nil {
		return nil
	}
	_, err := c.accounts.SetKeyRate(ctx, tx, actor, id, allowanceOf(rate.Requests))
	return keyRateRefusal(err, "/rate_limit/requests")
}

// sameExpiry is whether two optional expiries are the same moment, at the table's microseconds.
func sameExpiry(a, b *time.Time) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.Truncate(time.Microsecond).Equal(b.Truncate(time.Microsecond))
}

// readKey is the key get gives, in a read-only transaction or one that writes, with what its body shows besides: the
// spend left in its window and its routing preset.
func (c consoleAPI) readKey(ctx context.Context, cl call, get func(pg.Tx) (accounts.Key, error), readOnly bool) (key accounts.Key, used map[uuid.UUID]keyStats, presets map[uuid.UUID]routing.StoredPreset, err error) {
	run := c.db.Tx
	if readOnly {
		run = c.db.ReadTx
	}
	err = run(ctx, cl.scope, func(tx pg.Tx) (err error) {
		if key, err = get(tx); err != nil {
			return err
		}
		if used, err = keysUsed(ctx, tx, []accounts.Key{key}); err != nil {
			return err
		}
		presets, err = keyPresets(ctx, tx, []accounts.Key{key})
		return err
	})
	return key, used, presets, err
}

// SetKeyRateLimit replaces a call key's own request allowance; a user may only tighten it (accounts.SetKeyRate).
func (c consoleAPI) SetKeyRateLimit(ctx context.Context, request consoleapi.SetKeyRateLimitRequestObject) (consoleapi.SetKeyRateLimitResponseObject, error) {
	cl := callOf(ctx)
	id, err := keyID(request.KeyId)
	if err != nil {
		return nil, err
	}
	key, used, presets, err := c.readKey(ctx, cl, func(tx pg.Tx) (accounts.Key, error) {
		return c.accounts.SetKeyRate(ctx, tx, audit.User(uuid.UUID(cl.principal.UserID())), id, allowanceOf(request.Body.Requests))
	}, false)
	if err != nil {
		return nil, keyRateRefusal(err, "/requests")
	}
	return consoleapi.SetKeyRateLimit200JSONResponse(keyBody(key, cl.site.Currency, used, presets, c.snapshot())), nil
}

// DeleteKey deletes a key for good.
func (c consoleAPI) DeleteKey(ctx context.Context, request consoleapi.DeleteKeyRequestObject) (consoleapi.DeleteKeyResponseObject, error) {
	cl := callOf(ctx)
	id, err := keyID(request.KeyId)
	if err != nil {
		return nil, err
	}
	if err := c.db.Tx(ctx, cl.scope, func(tx pg.Tx) error {
		return c.accounts.DeleteKey(ctx, tx, audit.User(uuid.UUID(cl.principal.UserID())), id)
	}); err != nil {
		return nil, err
	}
	return consoleapi.DeleteKey204Response{}, nil
}
