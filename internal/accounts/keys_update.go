package accounts

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// UpdateKey replaces id's settings in tx, records what it changed, and returns the key as changed. Turning a disabled
// key on again is a change of settings like any other. The old settings are read in the key's row's turn, in this
// transaction, so the audit entry names what this change replaced and not what a change made at the same moment did.
// The next call with the key meets the new settings on every node: Admit reads them from the database.
func (s *Service) UpdateKey(ctx context.Context, tx pg.Tx, actor audit.Actor, id KeyID, k KeySettings) (Key, error) {
	before, err := s.queries.LockKey(ctx, tx, uuid.UUID(id))
	if errors.Is(err, pg.ErrNoRows) {
		return Key{}, ErrKeyNotFound
	}
	if err != nil {
		return Key{}, fmt.Errorf("update an API key: read it: %w", err)
	}
	status := "active"
	if k.Disabled {
		status = "disabled"
	}
	if k.Preset, err = s.rebind(ctx, tx, before, k.Preset); err != nil {
		return Key{}, err
	}
	if err := s.queries.UpdateKey(ctx, tx, UpdateKeyParams{
		ID: uuid.UUID(id), Name: k.Name, Status: status, SpendLimit: k.SpendLimit, LimitReset: nullable(k.LimitReset),
		Models: nilIfEmpty(k.Models), IpAllow: nilIfEmpty(k.IPAllow), PresetID: k.Preset,
	}); err != nil {
		return Key{}, fmt.Errorf("update an API key: %w", err)
	}
	if err := recordKey(ctx, tx, actor, "api_key.update", id, k.Name, before.SiteID, before.AccountID, keyChange(before, k)); err != nil {
		return Key{}, err
	}
	return s.GetKey(ctx, tx, id)
}

// SetKeyExpiry replaces id's expiry in tx, nil for none, and records it. A new expiry must be in the future, and a
// management key must keep one; the expiry the key already has is accepted whatever it is, so a page that sends back
// every setting with an edit can rename a key that has expired without giving it a new date. A key past its expiry
// is usable again once its expiry moves on: expiry is judged on every call (AdmitKey), not stored as a state.
func (s *Service) SetKeyExpiry(ctx context.Context, tx pg.Tx, actor audit.Actor, id KeyID, expires *time.Time) (Key, error) {
	before, err := s.queries.LockKey(ctx, tx, uuid.UUID(id))
	if errors.Is(err, pg.ErrNoRows) {
		return Key{}, ErrKeyNotFound
	}
	if err != nil {
		return Key{}, fmt.Errorf("change an API key's expiry: read it: %w", err)
	}
	if expires != nil { // the column keeps microseconds
		expires = new(expires.UTC().Truncate(time.Microsecond))
	}
	if sameTime(before.ExpiresAt, expires) {
		return s.GetKey(ctx, tx, id)
	}
	switch {
	case expires == nil && before.Kind == ManagementKey:
		return Key{}, ErrKeyExpiryRequired
	case expires != nil && !expires.After(s.now()):
		return Key{}, ErrKeyExpiryPast
	}
	if err := s.queries.SetKeyExpiry(ctx, tx, SetKeyExpiryParams{ID: uuid.UUID(id), ExpiresAt: expires}); err != nil {
		return Key{}, fmt.Errorf("change an API key's expiry: %w", err)
	}
	change := map[string]any{"before": before.ExpiresAt, "after": expires}
	if err := recordKey(ctx, tx, actor, "api_key.expiry", id, before.Name, before.SiteID, before.AccountID, change); err != nil {
		return Key{}, err
	}
	return s.GetKey(ctx, tx, id)
}

func sameTime(a, b *time.Time) bool {
	return a == nil && b == nil || a != nil && b != nil && a.Equal(*b)
}

// rebind is the routing preset a changed key is bound to: the one it has, when none is chosen or the chosen one is it,
// and otherwise the chosen one, once Config.KeyPreset found that the key may use it.
func (s *Service) rebind(ctx context.Context, tx pg.Tx, before LockKeyRow, chosen *uuid.UUID) (*uuid.UUID, error) {
	if chosen == nil || sameOptional(chosen, before.PresetID) {
		return before.PresetID, nil
	}
	if before.Kind != CallKey || s.keyPreset == nil {
		return nil, ErrKeyPreset
	}
	site, ok := s.snapshot.Load().sites[SiteID(before.SiteID)]
	if !ok {
		return nil, fmt.Errorf("update an API key: site %s is not in the snapshot", SiteID(before.SiteID).TypeID())
	}
	preset, err := s.keyPreset(ctx, tx, before.SiteID, before.AccountID, before.WorkspaceID, site.Currency, chosen)
	if err != nil {
		return nil, fmt.Errorf("update an API key: its routing preset: %w", err)
	}
	return &preset, nil
}

// keyChange is what a change to a key replaced, as the audit entry records it: the names of the settings that changed,
// and the values of those the log may hold, as they were and as they now are. A setting that did not change is in
// neither. The two lists are named and no more: a model list is up to 256 names of 200 characters, more than an entry's
// 8 KiB, and an address is personal data the log does not hold (platform/README.md「审计日志」).
func keyChange(before LockKeyRow, now KeySettings) map[string]any {
	changed := []string{}
	was, after := map[string]any{}, map[string]any{}
	disclose := func(name string, old, next any) {
		changed = append(changed, name)
		was[name], after[name] = old, next
	}
	if before.Name != now.Name {
		disclose("name", before.Name, now.Name)
	}
	if disabled := before.Status == "disabled"; disabled != now.Disabled {
		disclose("disabled", disabled, now.Disabled)
	}
	if !sameOptional(before.SpendLimit, now.SpendLimit) {
		disclose("spend_limit", before.SpendLimit, now.SpendLimit)
	}
	if reset := nullable(now.LimitReset); !sameOptional(before.LimitReset, reset) {
		disclose("limit_reset", before.LimitReset, reset)
	}
	if !slices.Equal(before.Models, nilIfEmpty(now.Models)) {
		changed = append(changed, "models")
	}
	if !slices.Equal(before.IpAllow, nilIfEmpty(now.IPAllow)) {
		changed = append(changed, "ip_allow")
	}
	if !sameOptional(before.PresetID, now.Preset) {
		disclose("preset_id", before.PresetID, now.Preset)
	}
	return map[string]any{"changed": changed, "before": was, "after": after}
}

// sameOptional is whether two optional values are both unset or both the same.
func sameOptional[T comparable](a, b *T) bool {
	return a == nil && b == nil || a != nil && b != nil && *a == *b
}
