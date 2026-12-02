package main

import (
	"net/http"
	"strings"
	"testing"

	"axiom/internal/platform/adminapi"
)

// TestRegistrationCodesHTTP: a code is shown once, in the answer that made it, and a replay of the key answers the same
// code without it; the list carries the prefix and never the code.
func TestRegistrationCodesHTTP(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	s := f.owner()
	codes := "/sites/" + f.siteID() + "/registration/codes"
	body, key := `{"note":"launch","max_uses":3,"reason":"launch week"}`, newKey()
	rec := f.change(s, http.MethodPost, codes, body, key)
	expectAdmin(t, "createRegistrationCode", rec, http.StatusCreated, "")
	var made adminapi.RegistrationCode
	decode(t, rec, &made)
	if made.Code == nil || !strings.HasPrefix(*made.Code, made.Prefix) || made.MaxUses == nil || *made.MaxUses != 3 || made.Note != "launch" {
		t.Fatalf("made %+v", made)
	}
	rec = f.change(s, http.MethodPost, codes, body, key)
	var replayed adminapi.RegistrationCode
	decode(t, rec, &replayed)
	if rec.Header().Get("Idempotency-Replayed") != "true" || replayed.Code != nil || replayed.Id != made.Id {
		t.Errorf("the replay: %q %+v", rec.Header().Get("Idempotency-Replayed"), replayed)
	}
	checkListedWithoutCode(t, f, s, codes, made)
}

// checkListedWithoutCode reads the list of one code: its prefix, never its text.
func checkListedWithoutCode(t *testing.T, f adminFixture, s session, codes string, made adminapi.RegistrationCode) {
	t.Helper()
	var list adminapi.RegistrationCodeList
	decode(t, f.do(http.MethodGet, codes, "", as(s)), &list)
	if len(list.Data) != 1 || list.Data[0].Code != nil || list.Data[0].Prefix != made.Prefix || list.NextCursor != nil {
		t.Errorf("the list: %+v", list)
	}
}

// TestRevokeRegistrationCodeHTTP: revoking is audited once and final; an unknown code is a 404, and an expiry in the
// past names its field.
func TestRevokeRegistrationCodeHTTP(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	s := f.owner()
	codes := "/sites/" + f.siteID() + "/registration/codes"
	var made adminapi.RegistrationCode
	decode(t, f.change(s, http.MethodPost, codes, `{"reason":"r"}`, newKey()), &made)
	revoke := codes + "/" + made.Id + "/revoke"
	expectAdmin(t, "revokeRegistrationCode", f.change(s, http.MethodPost, revoke, `{"reason":"leaked"}`, newKey()), http.StatusOK, "")
	var revoked adminapi.RegistrationCode
	decode(t, f.change(s, http.MethodPost, revoke, `{"reason":"again"}`, newKey()), &revoked)
	if !revoked.Revoked || f.auditCount("registration_code.revoke") != "1" {
		t.Errorf("revoked %+v, %s entries", revoked, f.auditCount("registration_code.revoke"))
	}
	expectAdmin(t, "an unknown code", f.change(s, http.MethodPost, codes+"/rgc_00000000000000000000000000/revoke", `{"reason":"r"}`, newKey()), http.StatusNotFound, codeNotFound)
	rec := f.change(s, http.MethodPost, codes, `{"expires_at":"2001-01-01T00:00:00Z","reason":"r"}`, newKey())
	expectAdmin(t, "an expiry in the past", rec, http.StatusBadRequest, codeInvalidRequest)
	if fields := errorDetailOf(t, rec).Fields; fields == nil || (*fields)[0].Pointer != "/expires_at" {
		t.Errorf("fields %v, want /expires_at", fields)
	}
}
