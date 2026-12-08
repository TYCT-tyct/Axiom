package adminsettings_test

import (
	"errors"
	"testing"
	"uuid"

	"axiom/internal/platform/adminsettings"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// TestCheckReason: on, an empty or blank reason is refused and anything else passes; off, everything passes.
func TestCheckReason(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name     string
		required bool
		reason   string
		refused  bool
	}{
		{"on, empty", true, "", true},
		{"on, spaces", true, "  \t\n", true},
		{"on, given", true, "checked the incident", false},
		{"on, given with padding", true, "  why  ", false},
		{"off, empty", false, "", false},
		{"off, spaces", false, "   ", false},
		{"off, given", false, "why", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			err := adminsettings.CheckReason(tc.required, tc.reason)
			if refused := errors.Is(err, adminsettings.ErrReasonRequired); refused != tc.refused || (err != nil) != tc.refused {
				t.Fatalf("CheckReason(%t, %q) = %v, want refused=%t", tc.required, tc.reason, err, tc.refused)
			}
		})
	}
}

// TestSettingDefaultsOffAndIsAudited: no row reads as both off; saving turns each on and off, each save with an entry,
// and an empty reason is recorded as none.
func TestSettingDefaultsOffAndIsAudited(t *testing.T) {
	t.Parallel()
	database := pgtest.New(t)
	db, err := pg.Open(t.Context(), database.App)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	scope := pg.NewScope(true, nil, nil)
	read := func() adminsettings.Settings {
		var got adminsettings.Settings
		if err := db.ReadTx(t.Context(), scope, func(tx pg.Tx) (err error) {
			got, err = adminsettings.Read(t.Context(), tx)
			return err
		}); err != nil {
			t.Fatal(err)
		}
		return got
	}
	if got := read(); got != (adminsettings.Settings{}) {
		t.Fatalf("a database nobody saved reads %+v", got)
	}
	actor := audit.User(uuid.NewV7())
	for _, want := range []adminsettings.Settings{{ReasonRequired: true}, {ConfirmByName: true}} {
		if err := db.Tx(t.Context(), scope, func(tx pg.Tx) error {
			return adminsettings.Save(t.Context(), tx, actor, want, "")
		}); err != nil {
			t.Fatal(err)
		}
		if got := read(); got != want {
			t.Fatalf("after saving %+v the settings read %+v", want, got)
		}
	}
	var entries, withReason int
	if err := db.ReadTx(t.Context(), scope, func(tx pg.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*), count(reason) FROM platform.audit_log WHERE action='admin_settings.update'`).Scan(&entries, &withReason)
	}); err != nil {
		t.Fatal(err)
	}
	if entries != 2 || withReason != 0 {
		t.Fatalf("audit entries = %d with %d reasons, want 2 with none", entries, withReason)
	}
}
