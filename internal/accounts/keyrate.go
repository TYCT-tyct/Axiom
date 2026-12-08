package accounts

import (
	"context"
	"errors"
	"fmt"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// maxRateRequests is the table's bound on every business rate setting.
const maxRateRequests = 1_000_000_000

// KeyRateError is a request rate the user may not give a key. Reason says why, in terms the user can act on.
type KeyRateError struct{ Reason string }

func (e *KeyRateError) Error() string { return "accounts: rate_requests " + e.Reason }

// EffectiveRate is the requests the key may make in a gateway window, 0 for no limit: its own allowance and the
// account's both apply, so the stricter counts, and an unset one inherits the account's.
func (k Key) EffectiveRate() int {
	own := 0
	if k.RateRequests != nil {
		own = int(*k.RateRequests)
	}
	switch {
	case k.RateRequests == nil || own == 0:
		return k.AccountRate
	case k.AccountRate == 0:
		return own
	default:
		return min(own, k.AccountRate)
	}
}

// checkKeyRate decides the allowance a user asks for a key (held is what the key has now; nil for a new key), against
// the account's effective one (0: none). A user may only tighten: an allowance above the account's, or none while the
// account has one, is refused. Asking for what the key already has is accepted whatever it is, since an administrator
// may have set it looser and a page that sends the setting back must not be refused for it.
func checkKeyRate(kind string, own, held *int32, account int) error {
	switch {
	case own == nil:
		return nil
	case kind != CallKey:
		return &KeyRateError{"a management key is not rate limited"}
	case *own < 0 || *own > maxRateRequests:
		return &KeyRateError{fmt.Sprintf("must be from 0 to %d", maxRateRequests)}
	case sameOptional(own, held), account == 0:
		return nil
	case *own == 0:
		return &KeyRateError{fmt.Sprintf("cannot be unlimited: the account allows %d requests per window", account)}
	case int(*own) > account:
		return &KeyRateError{fmt.Sprintf("cannot exceed the account's %d requests per window", account)}
	}
	return nil
}

// accountRate is the account's effective allowance in tx's scope.
func (s *Service) accountRate(ctx context.Context, tx pg.Tx, account AccountID) (int, error) {
	limit, err := s.RateLimit(ctx, tx, "account", uuid.UUID(account))
	return limit.Effective, err
}

// checkNewKeyRate refuses a new key's allowance that checkKeyRate would; a key asked for none reads nothing.
func (s *Service) checkNewKeyRate(ctx context.Context, tx pg.Tx, r KeyRequest) error {
	if r.RateRequests == nil {
		return nil
	}
	account, err := s.accountRate(ctx, tx, r.Account)
	if err != nil {
		return fmt.Errorf("create an API key: %w", err)
	}
	return checkKeyRate(r.Kind, r.RateRequests, nil, account)
}

// SetKeyRate replaces a call key's own request allowance in tx, nil to inherit the account's, and records it. It is
// the user's setting of it: see checkKeyRate for what is refused. The account's allowance is read without locking the
// account: one that changes meanwhile leaves the key looser than it, which the gateway holds both to, so the stricter
// still counts.
func (s *Service) SetKeyRate(ctx context.Context, tx pg.Tx, actor audit.Actor, id KeyID, requests *int32) (Key, error) {
	before, err := s.queries.LockKey(ctx, tx, uuid.UUID(id))
	if errors.Is(err, pg.ErrNoRows) {
		return Key{}, ErrKeyNotFound
	}
	if err != nil {
		return Key{}, fmt.Errorf("set an API key's rate limit: read it: %w", err)
	}
	account, err := s.accountRate(ctx, tx, AccountID(before.AccountID))
	if err != nil {
		return Key{}, fmt.Errorf("set an API key's rate limit: %w", err)
	}
	if err := checkKeyRate(before.Kind, requests, before.RateRequests, account); err != nil {
		return Key{}, err
	}
	if sameOptional(requests, before.RateRequests) {
		return s.GetKey(ctx, tx, id)
	}
	if err := s.queries.SetKeyRate(ctx, tx, SetKeyRateParams{ID: uuid.UUID(id), RateRequests: requests}); err != nil {
		return Key{}, fmt.Errorf("set an API key's rate limit: %w", err)
	}
	change := map[string]any{
		"changed": []string{"rate_requests"},
		"before":  map[string]any{"rate_requests": before.RateRequests},
		"after":   map[string]any{"rate_requests": requests},
	}
	if err := recordKey(ctx, tx, actor, "api_key.update", id, before.Name, before.SiteID, before.AccountID, change); err != nil {
		return Key{}, err
	}
	return s.GetKey(ctx, tx, id)
}
