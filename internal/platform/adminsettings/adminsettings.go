// Package adminsettings holds the platform-wide switches of the admin console: whether an admin operation must carry a
// reason, and whether a removal asks for the target's name typed (internal/platform/README.md「后台设置」).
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

// Settings are the switches; both are off until someone saves them.
type Settings struct {
	ReasonRequired bool
	ConfirmByName  bool
}

// Read reads the switches; before anyone saves them there is no row and both are off.
func Read(ctx context.Context, tx pg.Tx) (Settings, error) {
	var s Settings
	err := tx.QueryRow(ctx, `SELECT reason_required, confirm_by_name FROM platform.admin_settings WHERE id=$1`, uuid.Nil()).
		Scan(&s.ReasonRequired, &s.ConfirmByName)
	if errors.Is(err, pg.ErrNoRows) {
		return Settings{}, nil
	}
	return s, err
}

// Save saves the switches with their audit entry, in tx in the platform scope.
func Save(ctx context.Context, tx pg.Tx, actor audit.Actor, s Settings, reason string) error {
	was, err := Read(ctx, tx)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO platform.admin_settings(id,reason_required,confirm_by_name) VALUES($1,$2,$3)
 ON CONFLICT(id) DO UPDATE SET reason_required=excluded.reason_required, confirm_by_name=excluded.confirm_by_name`,
		uuid.Nil(), s.ReasonRequired, s.ConfirmByName); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Event{
		Actor: actor, Action: "admin_settings.update", Reason: reason,
		Target: audit.Target{Module: "platform", Kind: "admin_settings", ID: uuid.Nil().String()},
		Detail: map[string]any{
			"reason_required": s.ReasonRequired, "confirm_by_name": s.ConfirmByName,
			"was": map[string]any{"reason_required": was.ReasonRequired, "confirm_by_name": was.ConfirmByName},
		},
	})
}
