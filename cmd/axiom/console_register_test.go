package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"regexp"
	"testing"
	"time"

	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pgtest"
)

// TestRegistrationHTTP: on a site that verifies addresses, the code is mailed with 202 and a resend within the minute
// is a 429 with its wait; registration refuses a wrong code and an unusable invite code by name, then makes the user
// and answers with a session the cookie carries, as a sign-in does.
func TestRegistrationHTTP(t *testing.T) {
	t.Parallel()
	c, _ := ownerFixture.get(t, buildOwnerDatabase)
	if err := pgtest.Run(c.t.Context(), c.database.Superuser,
		`UPDATE accounts.sites SET registration = 'open' WHERE is_main`,
		`INSERT INTO accounts.site_settings (site_id, registration_email_verification, registration_human_check,
			registration_domain_burst, registration_domain_per_hour)
		 SELECT id, true, false, 100, 1000 FROM accounts.sites WHERE is_main
		 ON CONFLICT (site_id) DO UPDATE SET registration_email_verification = true, registration_human_check = false`); err != nil {
		t.Fatal(err)
	}
	f := startNodeWithRegistration(c, &testClock{now: time.Now()})
	if err := f.queue.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(t.Context()), 10*time.Second)
		defer cancel()
		if err := f.queue.Stop(ctx); err != nil {
			t.Error(err)
		}
	})
	const email, chosen = "open@example.com", "a first horse battery"
	expect(t, "sendRegistrationCode", f.do(http.MethodPost, "/auth/register/code", `{"email":"`+email+`","language":"en"}`), http.StatusAccepted, "")
	again := f.do(http.MethodPost, "/auth/register/code", `{"email":"`+email+`","language":"en"}`)
	expect(t, "sendRegistrationCode again", again, http.StatusTooManyRequests, consoleapi.ErrorCodeRateLimited)
	if wait := again.Header().Get("Retry-After"); wait == "" || wait == "0" {
		t.Errorf("Retry-After %q", wait)
	}
	body := f.text(`SELECT text_body FROM platform.mail_outbox WHERE recipient = '<` + email + `>' ORDER BY created_at DESC LIMIT 1`)
	code := regexp.MustCompile(`(?m)^[0-9]{6}$`).FindString(body)
	if code == "" {
		t.Fatalf("no code in the mail: %q", body)
	}
	register := func(extra string) *httptest.ResponseRecorder {
		return f.do(http.MethodPost, "/auth/register", `{"email":"`+email+`","password":"`+chosen+`"`+extra+`}`)
	}
	expect(t, "register with a wrong code", register(`,"email_code":"`+wrongDigits(code)+`"`), http.StatusUnprocessableEntity, consoleapi.ErrorCodeInvalidEmailCode)
	refused := register(`,"email_code":"` + code + `","invite_code":"nosuchcode0000aa"`)
	expect(t, "register with an unusable invite code", refused, http.StatusUnprocessableEntity, consoleapi.ErrorCodeInvalidInvite)
	if fields := errorOf(t, refused).Fields; fields == nil || len(*fields) != 1 || (*fields)[0].Pointer != "/invite_code" {
		t.Errorf("the invite refusal names %+v, want /invite_code", fields)
	}
	if err := pgtest.Run(t.Context(), c.database.Superuser, `INSERT INTO accounts.legal_documents (site_id, kind, locale, version, body)
		SELECT id, 'terms', 'zh', 1, 'Placeholder terms of service for tests: this is not a real agreement.' FROM accounts.sites WHERE is_main`); err != nil {
		t.Fatal(err)
	}
	expect(t, "register without consent", register(`,"email_code":"`+code+`"`), http.StatusForbidden, consoleapi.ErrorCodeConsentRequired)
	rec := register(`,"email_code":"` + code + `","consent":[{"kind":"terms","locale":"zh","version":1}]`)
	expect(t, "register", rec, http.StatusCreated, "")
	s := f.sessionOf(rec)
	expect(t, "the registration's session", f.do(http.MethodGet, "/session", "", as(s)), http.StatusOK, "")
	if got := f.text(`SELECT count(*)::text FROM accounts.users WHERE email = '` + email + `' AND email_verified_at IS NOT NULL`); got != "1" {
		t.Fatalf("verified users %s, want 1", got)
	}
	expect(t, "register again", register(`,"email_code":"`+code+`"`), http.StatusUnprocessableEntity, consoleapi.ErrorCodeEmailCodeExpired)
}

func wrongDigits(code string) string {
	if code == "000000" {
		return "000001"
	}
	return "000000"
}
