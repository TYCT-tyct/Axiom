package accounts_test

import (
	"net/netip"
	"slices"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/accounts"
	"axiom/internal/platform/pg"
)

// TestNewLocationNotice: the first sign-in has nothing to compare with, a network seen before (an IPv4 /24, an IPv6
// /48) or another surface's sign-in makes no notice, and each network the user has not signed in from makes exactly one.
func TestNewLocationNotice(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	for _, c := range []struct {
		host string
		ip   string
		want []string // every new_location notice's network so far
	}{
		{console, "203.0.113.1", nil},
		{console, "203.0.113.200", nil},
		{admin, "192.0.2.9", nil},
		{console, "198.51.100.5", []string{"198.51.100.0/24"}},
		{console, "198.51.100.77", []string{"198.51.100.0/24"}},
		{console, "2001:db8:1:2::1", []string{"198.51.100.0/24", "2001:db8:1::/48"}},
		{console, "2001:db8:1:ffff::1", []string{"198.51.100.0/24", "2001:db8:1::/48"}},
		{console, "::ffff:203.0.113.9", []string{"198.51.100.0/24", "2001:db8:1::/48"}},
	} {
		signInWith(t, x, c.host, x.email, netip.MustParseAddr(c.ip), "")
		got := texts(t, x.db, platform, "SELECT detail FROM accounts.user_notices WHERE kind='new_location'")
		slices.Sort(got)
		if diff := cmp.Diff(c.want, got); diff != "" {
			t.Errorf("after %s at %s (-want +got):\n%s", c.host, c.ip, diff)
		}
	}
}

// TestNotificationSwitchesNewLocationAndKeyLeak: both are on until changed, an update that leaves one out keeps what is
// stored, and a stale writer that omits them cannot undo another request's change.
func TestNotificationSwitchesNewLocationAndKeyLeak(t *testing.T) {
	t.Parallel()
	db, _ := open(t)
	read := func() accounts.NotificationPreferences {
		var p accounts.NotificationPreferences
		noticeTx(t, db, func(tx pg.Tx) (err error) {
			p, err = accounts.GetNotificationPreferences(t.Context(), tx, u1)
			return err
		})
		return p
	}
	write := func(p accounts.NotificationPreferences, o accounts.OptionalSwitches) {
		noticeTx(t, db, func(tx pg.Tx) error {
			return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, u1, p, o)
		})
	}
	if p := read(); !p.NewLocation || !p.KeyLeak {
		t.Fatalf("defaults: %+v", p)
	}
	off, on := false, true
	base := accounts.NotificationPreferences{Language: "en"}
	for _, c := range []struct {
		name              string
		optional          accounts.OptionalSwitches
		wantNew, wantLeak bool
	}{
		{"new location off", accounts.OptionalSwitches{NewLocation: &off}, false, true},
		{"omitted keeps both", accounts.OptionalSwitches{}, false, true},
		{"key leak off", accounts.OptionalSwitches{KeyLeak: &off}, false, false},
		{"both on", accounts.OptionalSwitches{NewLocation: &on, KeyLeak: &on}, true, true},
	} {
		write(base, c.optional)
		if p := read(); p.NewLocation != c.wantNew || p.KeyLeak != c.wantLeak {
			t.Errorf("%s: new_location=%v key_leak=%v, want %v %v", c.name, p.NewLocation, p.KeyLeak, c.wantNew, c.wantLeak)
		}
	}
}

// TestProfileDates: the registration date comes from the user's ID, and the password's date is empty until the password
// is set, then the time of the change.
func TestProfileDates(t *testing.T) {
	t.Parallel()
	x := recoverySite(t)
	p, _ := profilePrincipal(t, x)
	before, err := x.s.Profile(t.Context(), p)
	if err != nil {
		t.Fatal(err)
	}
	if before.RegisteredAt == nil || time.Since(*before.RegisteredAt).Abs() > time.Minute {
		t.Errorf("registered at %v, want about now", before.RegisteredAt)
	}
	if before.PasswordChangedAt != nil {
		t.Errorf("password changed at %v before any change", before.PasswordChangedAt)
	}
	if _, _, err := x.s.ChangePassword(t.Context(), p, accounts.PasswordChange{CurrentPassword: password, NewPassword: changedPassword}); err != nil {
		t.Fatal(err)
	}
	after, err := x.s.Profile(t.Context(), p)
	if err != nil {
		t.Fatal(err)
	}
	if after.PasswordChangedAt == nil || time.Since(*after.PasswordChangedAt).Abs() > time.Minute {
		t.Errorf("password changed at %v, want about now", after.PasswordChangedAt)
	}
	if *after.RegisteredAt != *before.RegisteredAt {
		t.Errorf("registered at moved from %v to %v", before.RegisteredAt, after.RegisteredAt)
	}
}

// TestWorkspaceLook: a workspace's description, icon and colour are replaced when sent, kept when left out and cleared by
// an empty string, and each change is audited with the name of what changed.
func TestWorkspaceLook(t *testing.T) {
	t.Parallel()
	r := newWorkspaceRig(t)
	prod, err := r.create("Prod")
	if err != nil {
		t.Fatal(err)
	}
	str := func(s string) *string { return &s }
	update := func(set accounts.LookChange) accounts.Look {
		var w accounts.WorkspaceInfo
		if err := r.inA1(func(tx pg.Tx) (err error) {
			w, err = r.s.UpdateWorkspace(t.Context(), tx, system, accounts.AccountID(a1), prod.ID, accounts.WorkspaceChange{Name: "Prod", Look: set})
			return err
		}); err != nil {
			t.Fatal(err)
		}
		return w.Look
	}
	full := accounts.Look{Description: "Live traffic", Icon: "rocket", Color: "#3366ff"}
	for _, c := range []struct {
		name string
		set  accounts.LookChange
		want accounts.Look
	}{
		{"set all", accounts.LookChange{Description: str("Live traffic"), Icon: str("rocket"), Color: str("#3366ff")}, full},
		{"left out keeps", accounts.LookChange{}, full},
		{"one part", accounts.LookChange{Icon: str("flask")}, accounts.Look{Description: "Live traffic", Icon: "flask", Color: "#3366ff"}},
		{"empty clears", accounts.LookChange{Description: str(""), Color: str("")}, accounts.Look{Icon: "flask"}},
	} {
		if got := update(c.set); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
		var read accounts.WorkspaceInfo
		if err := r.inA1(func(tx pg.Tx) (err error) {
			read, err = r.s.GetWorkspace(t.Context(), tx, accounts.AccountID(a1), prod.ID)
			return err
		}); err != nil || read.Look != c.want {
			t.Errorf("%s: stored %+v, %v, want %+v", c.name, read.Look, err, c.want)
		}
	}
	changes := texts(t, r.db, platform, "SELECT detail->>'changed' FROM platform.audit_log WHERE action='workspace.update' AND target_id='"+prod.ID.TypeID()+"' ORDER BY at, id")
	if want := []string{`["description", "icon", "color"]`, `["icon"]`, `["description", "color"]`}; !slices.Equal(changes, want) {
		t.Errorf("audited changes %v, want %v", changes, want)
	}
}
