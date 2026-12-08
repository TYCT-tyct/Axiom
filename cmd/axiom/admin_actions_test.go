package main

import (
	"net/http"
	"testing"

	"axiom/internal/platform/adminapi"
)

// reasonWorld is the admin with a change that takes a reason to make, and the readers of what it left.
type reasonWorld struct {
	adminFixture
	s     session
	brand string
}

func newReasonWorld(t *testing.T) reasonWorld {
	t.Helper()
	f := newAdminFixture(t)
	return reasonWorld{f, f.owner(), "/sites/" + f.siteID() + "/brand"}
}

// auditedReason is the reason of the newest entry of the action, "none" when it holds none.
func (w reasonWorld) auditedReason(action string) string {
	return w.text("SELECT coalesce(reason, 'none') FROM platform.audit_log WHERE action = '" + action + "' ORDER BY at DESC, id DESC LIMIT 1")
}

// sessionRequires is what the session tells the pages about the setting.
func (w reasonWorld) sessionRequires(t *testing.T) *bool {
	t.Helper()
	var got adminapi.Session
	decode(t, w.do(http.MethodGet, "/session", "", as(w.s)), &got)
	return got.ReasonRequired
}

func (w reasonWorld) setRequired(t *testing.T, body string) {
	t.Helper()
	expectAdmin(t, "setAdminActionSettings", w.change(w.s, http.MethodPut, "/settings/admin-actions", body, newKey()), http.StatusOK, "")
}

// TestReasonIsOptionalByDefault: an operation goes through without a reason, or with only blanks, and its audit entry
// holds none; the session says the reason is not required.
func TestReasonIsOptionalByDefault(t *testing.T) {
	t.Parallel()
	w := newReasonWorld(t)
	if got := w.sessionRequires(t); got == nil || *got {
		t.Fatalf("session.reason_required = %v by default", got)
	}
	for name, body := range map[string]string{
		"no reason": `{"brand_color":"#335DDF"}`, "an empty reason": `{"brand_color":"#445DDF","reason":""}`, "a blank reason": `{"brand_color":"#555DDF","reason":"   "}`,
	} {
		expectAdmin(t, name+", setting off", w.change(w.s, http.MethodPut, w.brand, body, newKey()), http.StatusOK, "")
		if got := w.auditedReason("site_brand.update"); got != "none" {
			t.Errorf("%s: the audit entry holds %q", name, got)
		}
	}
}

// TestReplayAnswersBeforeTheReasonCheck: a request that went through without a reason and is sent again with its key (the
// response was lost) gets the stored response even though the setting was turned on in between; the same body under a
// new key is refused, and so is a key another request used.
func TestReplayAnswersBeforeTheReasonCheck(t *testing.T) {
	t.Parallel()
	w := newReasonWorld(t)
	const body = `{"brand_color":"#335DDF"}`
	key := newKey()
	expectAdmin(t, "the first request, setting off", w.change(w.s, http.MethodPut, w.brand, body, key), http.StatusOK, "")
	w.setRequired(t, `{"reason_required":true}`)

	rec := w.change(w.s, http.MethodPut, w.brand, body, key)
	expectAdmin(t, "the replay, setting on", rec, http.StatusOK, "")
	if got := rec.Header().Get("Idempotency-Replayed"); got != "true" {
		t.Errorf("Idempotency-Replayed = %q, want true", got)
	}
	expectAdmin(t, "a new key, setting on", w.change(w.s, http.MethodPut, w.brand, body, newKey()), http.StatusUnprocessableEntity, codeUnprocessable)
	expectAdmin(t, "another request under the key", w.change(w.s, http.MethodPut, w.brand, `{"brand_color":"#445DDF"}`, key), http.StatusConflict, codeIdempotencyReuse)
}

// TestReasonRequiredOnceThePlatformAsks: with the setting on, the same operation without a reason, with an empty one or
// with blanks is a 422 naming the field and changes nothing, and one with a reason goes through, trimmed. The setting
// is audited, readable on the session, and turning it off (which then needs a reason itself) returns to optional.
func TestReasonRequiredOnceThePlatformAsks(t *testing.T) {
	t.Parallel()
	w := newReasonWorld(t)
	w.setRequired(t, `{"reason_required":true}`)
	if got := w.sessionRequires(t); got == nil || !*got {
		t.Fatalf("session.reason_required = %v after turning it on", got)
	}
	for name, body := range map[string]string{
		"absent": `{"brand_color":"#335DDF"}`, "empty": `{"brand_color":"#335DDF","reason":""}`, "blank": `{"brand_color":"#335DDF","reason":" \t "}`,
	} {
		rec := w.change(w.s, http.MethodPut, w.brand, body, newKey())
		expectAdmin(t, name+" reason, setting on", rec, http.StatusUnprocessableEntity, codeUnprocessable)
		if fields := errorDetailOf(t, rec).Fields; fields == nil || len(*fields) != 1 || (*fields)[0].Pointer != "/reason" {
			t.Errorf("%s reason: fields %v, want /reason", name, fields)
		}
	}
	if got := w.auditCount("site_brand.update"); got != "0" {
		t.Errorf("%s changes were audited though every one was refused", got)
	}
	expectAdmin(t, "a reason, setting on", w.change(w.s, http.MethodPut, w.brand, `{"brand_color":"#335DDF","reason":" the owner asked "}`, newKey()), http.StatusOK, "")
	if got := w.auditedReason("site_brand.update"); got != "the owner asked" {
		t.Errorf("the audit entry holds %q, want the reason trimmed", got)
	}

	expectAdmin(t, "turn it off without a reason", w.change(w.s, http.MethodPut, "/settings/admin-actions", `{"reason_required":false}`, newKey()), http.StatusUnprocessableEntity, codeUnprocessable)
	w.setRequired(t, `{"reason_required":false,"reason":"too much friction"}`)
	expectAdmin(t, "no reason, setting off again", w.change(w.s, http.MethodPut, w.brand, `{"brand_color":"#665DDF"}`, newKey()), http.StatusOK, "")
	if got := w.auditCount("admin_settings.update"); got != "2" {
		t.Errorf("%s audit entries of the setting, want 2", got)
	}
}

// TestConfirmByNameIsOffUntilSaved: the session says a removal needs no typed name until the setting is saved on, and
// a save that leaves it out turns it off again.
func TestConfirmByNameIsOffUntilSaved(t *testing.T) {
	t.Parallel()
	w := newReasonWorld(t)
	confirm := func() *bool {
		var got adminapi.Session
		decode(t, w.do(http.MethodGet, "/session", "", as(w.s)), &got)
		return got.ConfirmByName
	}
	for _, step := range []struct {
		body string
		want bool
	}{{"", false}, {`{"reason_required":false,"confirm_by_name":true}`, true}, {`{"reason_required":false}`, false}} {
		if step.body != "" {
			w.setRequired(t, step.body)
		}
		if got := confirm(); got == nil || *got != step.want {
			t.Fatalf("after %q session.confirm_by_name = %v, want %t", step.body, got, step.want)
		}
	}
}
