package routing

import (
	"context"
	"errors"
	"fmt"
	"time"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// Failover is an account's choice of what a call does when an attempt fails (docs/domains/routing.md「账户的失败换线路」).
// The zero value is the default every account without a choice has: another line is tried, and an attempt waits for
// its upstream as long as the gateway's own limit says.
type Failover struct {
	Off     bool          // no other endpoint after a failed attempt, as a request's provider.allow_fallbacks: false
	Timeout time.Duration // how long an attempt waits for its upstream to begin answering; 0 is the gateway's limit
}

// The bounds of Failover.Timeout, which the table's check repeats: whole seconds, never past the gateway's own wait.
const (
	minFailoverTimeout = time.Second
	maxFailoverTimeout = 60 * time.Second
)

// ErrFailoverTimeout is a timeout outside the bounds, or not whole seconds.
var ErrFailoverTimeout = errors.New("routing: the failover timeout must be whole seconds from 1 to 60")

// StoredFailover is an account's setting with its version: 0 when the account never set one.
type StoredFailover struct {
	Failover
	Version int64
}

// FailoverRule is one account's setting as a routing snapshot holds it.
type FailoverRule struct {
	Account AccountID
	Failover
}

func (r FailoverRule) addTo(s *Snapshot) { s.failover[r.Account] = r.Failover }

// ReadFailover is the account's setting, the default when it never set one.
func ReadFailover(ctx context.Context, tx pg.Tx, account AccountID) (StoredFailover, error) {
	var (
		f       StoredFailover
		seconds *int64
	)
	err := tx.QueryRow(ctx, `SELECT NOT fallbacks, timeout_seconds, version FROM routing.account_failover WHERE account_id = $1`,
		uuid.UUID(account)).Scan(&f.Off, &seconds, &f.Version)
	if errors.Is(err, pg.ErrNoRows) {
		return StoredFailover{}, nil
	}
	if err != nil {
		return StoredFailover{}, fmt.Errorf("routing: read the account's failover: %w", err)
	}
	if seconds != nil {
		f.Timeout = time.Duration(*seconds) * time.Second
	}
	return f, nil
}

// SetFailover replaces the account's setting if it is still at version (ErrPresetStale when it moved on), and records
// the change with the actor's reason. Writing what is already there changes nothing and keeps the version.
func SetFailover(ctx context.Context, tx pg.Tx, actor audit.Actor, site SiteID, rule FailoverRule, version int64, reason string) (StoredFailover, error) {
	account, f := rule.Account, rule.Failover
	if f.Timeout != 0 && (f.Timeout < minFailoverTimeout || f.Timeout > maxFailoverTimeout || f.Timeout%time.Second != 0) {
		return StoredFailover{}, ErrFailoverTimeout
	}
	before, err := ReadFailover(ctx, tx, account)
	if err != nil {
		return StoredFailover{}, err
	}
	if before.Version != version {
		return StoredFailover{}, ErrPresetStale
	}
	if before.Failover == f {
		return before, nil
	}
	var seconds *int64
	if f.Timeout != 0 {
		s := int64(f.Timeout / time.Second)
		seconds = &s
	}
	// Of two writers that read the same version, the second loses: its insert meets the first's row, or its update finds
	// the version gone. Neither waits on a lock the read did not take.
	args := []any{uuid.UUID(account), !f.Off, seconds, actorID(actor)}
	query := `UPDATE routing.account_failover SET fallbacks = $2, timeout_seconds = $3, version = version + 1, updated_by = $4,
		updated_at = statement_timestamp() WHERE account_id = $1 AND version = $5`
	if version == 0 {
		query = `INSERT INTO routing.account_failover (account_id, fallbacks, timeout_seconds, updated_by, site_id)
			VALUES ($1, $2, $3, $4, $5) ON CONFLICT (account_id) DO NOTHING`
		args = append(args, uuid.UUID(site))
	} else {
		args = append(args, version)
	}
	tag, err := tx.Exec(ctx, query, args...)
	if err != nil {
		return StoredFailover{}, presetWriteErr("set the account's failover", err)
	}
	if tag.RowsAffected() == 0 {
		return StoredFailover{}, ErrPresetStale
	}
	after := StoredFailover{Failover: f, Version: version + 1}
	return after, audit.Record(ctx, tx, audit.Event{
		Actor: actor, Action: "routing.failover.update", Reason: reason,
		Target: audit.Target{Module: "routing", Kind: "account_failover", ID: uuid.UUID(account).String(), Site: uuid.UUID(site), Account: uuid.UUID(account)},
		Detail: map[string]any{"before": before.detail(), "after": after.detail()},
	})
}

func (f StoredFailover) detail() map[string]any {
	return map[string]any{"fallbacks": !f.Off, "timeout_seconds": int64(f.Timeout / time.Second), "version": f.Version}
}

// FailoverRules reads every account's setting for a snapshot, in the platform scope: only the accounts that made a
// choice have a row.
func FailoverRules(ctx context.Context, tx pg.Tx) ([]FailoverRule, error) {
	rows, err := tx.Query(ctx, `SELECT account_id, NOT fallbacks, COALESCE(timeout_seconds, 0) FROM routing.account_failover`)
	if err != nil {
		return nil, fmt.Errorf("routing: read the accounts' failover: %w", err)
	}
	defer rows.Close()
	var out []FailoverRule
	for rows.Next() {
		var (
			r       FailoverRule
			id      uuid.UUID
			seconds int64
		)
		if err := rows.Scan(&id, &r.Off, &seconds); err != nil {
			return nil, fmt.Errorf("routing: read the accounts' failover: %w", err)
		}
		r.Account, r.Timeout = AccountID(id), time.Duration(seconds)*time.Second
		out = append(out, r)
	}
	return out, rows.Err()
}
