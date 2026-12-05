package main

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"axiom/internal/platform/adminapi"
)

// TestAdminSelfProtection: the admin answers an operator's change to their own sign-in or grants, and a change that
// would leave no active administrator, with a 409 whose code says which, and records nothing.
func TestAdminSelfProtection(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	owner := f.owner()
	f.addUser("manager@example.com", "support")
	f.run(`UPDATE accounts.roles SET permissions = permissions || '{platform_grants.manage,users.manage}' WHERE name = 'support'`)
	if err := f.svc.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	manager := f.verified("manager@example.com")
	self, ownerID, managerID := `{"disabled":true,"reason":"r"}`, f.userOf(ownerEmail), f.userOf("manager@example.com")
	for _, c := range []struct {
		what       string
		as         session
		path, body string
		code       errorCode
	}{
		{"disabling one's own sign-in", owner, "/users/" + ownerID + "/sign-in", self, codeSelfChange},
		{"revoking one's own role", owner, "/users/" + ownerID + "/platform-grants/admin", `{"revoked":true,"reason":"r"}`, codeSelfChange},
		{"revoking one's own grant of another role", manager, "/users/" + managerID + "/platform-grants/support", `{"revoked":true,"reason":"r"}`, codeSelfChange},
		{"disabling the last administrator", manager, "/users/" + ownerID + "/sign-in", self, codeLastAdmin},
		{"revoking the last administrator's role", manager, "/users/" + ownerID + "/platform-grants/admin", `{"revoked":true,"reason":"r"}`, codeLastAdmin},
	} {
		expectAdmin(t, c.what, f.change(c.as, http.MethodPut, c.path, c.body, newKey()), http.StatusConflict, c.code)
	}
	if f.auditCount("user.sign_in_change") != "0" || f.auditCount("platform_grant.status_change") != "0" {
		t.Error("a refusal was recorded as a change")
	}
	expectAdmin(t, "the owner after the refusals", f.do(http.MethodGet, "/users", "", as(owner)), http.StatusOK, "")
	expectAdmin(t, "the owner disables the manager", f.change(owner, http.MethodPut, "/users/"+managerID+"/sign-in", self, newKey()), http.StatusNoContent, "")
}

// TestAdminReplaceTotp: the admin's session read tells the page when it began, its limits and the recovery codes left;
// replacing the authenticator there answers with new codes and a new session, which reads a full set again.
func TestAdminReplaceTotp(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	owner, secret := f.enrolled(ownerEmail)
	const want = "lasts 12h0m0s, idles 1800, codes 10, roles [admin]"
	if got := limitsOf(f.readSession(owner)); got != want {
		t.Fatalf("the session read: %s, want %s", got, want)
	}
	rec := f.do(http.MethodPost, "/auth/totp/setup", "", as(owner))
	expectAdmin(t, "beginTotpSetup", rec, http.StatusOK, "")
	var setup adminapi.TotpSetup
	decode(t, rec, &setup)
	f.clock.Advance(30 * time.Second)
	body := `{"secret":"` + setup.Secret + `","current_code":"` + totpCode(t, secret, f.clock.Now()) + `","code":"` + totpCode(t, setup.Secret, f.clock.Now()) + `"}`
	rec = f.do(http.MethodPost, "/auth/totp/replace", body, as(owner))
	expectAdmin(t, "replaceTotp", rec, http.StatusOK, "")
	expectSessionCookie(t, rec)
	var changed adminapi.FactorChange
	decode(t, rec, &changed)
	if len(changed.RecoveryCodes) != 10 {
		t.Fatalf("%d recovery codes", len(changed.RecoveryCodes))
	}
	expectAdmin(t, "the session that replaced it", f.do(http.MethodGet, "/session", "", as(owner)), http.StatusUnauthorized, codeUnauthenticated)
	if got := limitsOf(f.readSession(session{rec.Result().Cookies()[0], changed.CsrfToken})); got != want {
		t.Errorf("the new session read: %s, want %s", got, want)
	}
	if f.auditCount("user.totp_replace") != "1" {
		t.Error("the replacement was not recorded")
	}
}

// TestAdminSessionHidesRolesBeforeTwoStep: a session that proved only the password, with or without a second factor
// to pass, is not told the platform roles or the recovery codes left; one that passed it is.
func TestAdminSessionHidesRolesBeforeTwoStep(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	password := f.readSession(f.signIn(ownerEmail)) // read now: turning on two-step verification ends it
	verified := f.readSession(f.verified(ownerEmail))
	pending := f.readSession(f.signIn(ownerEmail))
	for _, c := range []struct {
		what  string
		got   adminapi.Session
		level adminapi.SessionLevel
		want  string
	}{
		{"a password session", password, "password", "lasts 12h0m0s, idles 1800, codes -, roles -"},
		{"a pending session", pending, "pending_mfa", "lasts 5m0s, idles 300, codes -, roles -"},
		{"a verified session", verified, "mfa", "lasts 12h0m0s, idles 1800, codes 10, roles [admin]"},
	} {
		if got := c.got; got.Level != c.level || limitsOf(got) != c.want {
			t.Errorf("%s: level %s, %s; want %s, %s", c.what, got.Level, limitsOf(got), c.level, c.want)
		}
	}
}

// limitsOf spells what an admin session read tells of the session's limits, the recovery codes left and the roles; a
// field left out is "-".
func limitsOf(s adminapi.Session) string {
	lasts := "-"
	if s.SignedInAt != nil && s.MaxExpiresAt != nil {
		lasts = s.MaxExpiresAt.Sub(*s.SignedInAt).String()
	}
	return fmt.Sprintf("lasts %s, idles %s, codes %s, roles %s", lasts, spelled(s.IdleTimeoutSeconds), spelled(s.RecoveryCodesLeft), spelled(s.PlatformRoles))
}

func spelled[T any](p *T) string {
	if p == nil {
		return "-"
	}
	return fmt.Sprint(*p)
}
