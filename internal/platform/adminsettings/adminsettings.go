// Package adminsettings holds the platform-wide switches of the admin console. Today there is one: whether an admin
// operation must carry a reason (internal/platform/README.md「后台设置」).
package adminsettings

import (
	"context"
	"errors"
	"strings"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
)

// ErrReasonRequired says the setting is on and the request gave no reason, or only blanks.
var ErrReasonRequired = errors.New("adminsettings: a reason is required")

// CheckReason is the one place the setting is applied: with it on, a reason that is empty after trimming is refused;
// with it off, any reason (the empty one included) passes and is recorded as given.
func CheckReason(required bool, reason string) error {
	if required && strings.TrimSpace(reason) == "" {
		return ErrReasonRequired
	}
	return nil
}

// ReasonRequired reads the switch; before anyone saves it there is no row and the answer is false.
func ReasonRequired(ctx context.Context, tx pg.Tx) (bool, error) {
	var required bool
	err := tx.QueryRow(ctx, `SELECT reason_required FROM platform.admin_settings WHERE id=$1`, uuid.Nil()).Scan(&required)
	if errors.Is(err, pg.ErrNoRows) {
		return false, nil
	}
	return required, err
}

// SetReasonRequired saves the switch with its audit entry, in tx in the platform scope.
func SetReasonRequired(ctx context.Context, tx pg.Tx, actor audit.Actor, required bool, reason string) error {
	was, err := ReasonRequired(ctx, tx)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO platform.admin_settings(id,reason_required) VALUES($1,$2)
 ON CONFLICT(id) DO UPDATE SET reason_required=excluded.reason_required`, uuid.Nil(), required); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Event{
		Actor: actor, Action: "admin_settings.update", Reason: reason,
		Target: audit.Target{Module: "platform", Kind: "admin_settings", ID: uuid.Nil().String()},
		Detail: map[string]any{"reason_required": required, "was": was},
	})
}
