package main

import (
	"net/http"
	"strings"
	"testing"
	"uuid"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/accounts"
	"axiom/internal/platform/adminapi"
	"axiom/internal/platform/audit"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
)

// TestSiteHelpLinks: the help links are stored with the site's settings, audited, kept when a page built without them
// saves another setting, replaced whole when sent, and refused unless they are https:// or mailto: addresses.
func TestSiteHelpLinks(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	s := f.owner()
	site := f.siteID()
	put := func(settings string) *adminapi.SiteSettingsView {
		rec := f.change(s, http.MethodPut, "/sites/"+site+"/settings", `{"settings":`+settings+`,"reason":"links"}`, newKey())
		expectAdmin(t, "updateSiteSettings "+settings, rec, http.StatusOK, "")
		var view adminapi.SiteSettingsView
		decode(t, rec, &view)
		return &view
	}
	want := &adminapi.SiteHelpLinks{DocsUrl: new("https://docs.example.com"), ContactUrl: new("mailto:help@example.com")}
	if diff := cmp.Diff(want, put(`{"help_links":{"docs_url":"https://docs.example.com","contact_url":"mailto:help@example.com"}}`).Settings.HelpLinks); diff != "" {
		t.Errorf("the links as stored (-want +got):\n%s", diff)
	}
	if got := f.getSettings(s, site).Settings.HelpLinks; !cmp.Equal(want, got) {
		t.Errorf("getSiteSettings: %+v, want %+v", got, want)
	}
	f.expectAudit("site_settings.update", map[string]string{
		"detail->'after'->>'docs_url'":    "https://docs.example.com",
		"detail->'before'->>'docs_url'":   "",
		"detail->'after'->>'contact_url'": "mailto:help@example.com",
	})

	// A page that does not know the field keeps the stored links; one that sends it replaces all three.
	if got := put(`{"admin_idle_timeout_seconds":900}`).Settings.HelpLinks; !cmp.Equal(want, got) {
		t.Errorf("links after a save without them: %+v, want %+v", got, want)
	}
	if got := put(`{"help_links":{"status_url":"https://status.example.com"}}`).Settings.HelpLinks; !cmp.Equal(&adminapi.SiteHelpLinks{StatusUrl: new("https://status.example.com")}, got) {
		t.Errorf("links after a replacement: %+v", got)
	}
	if got := put(`{"help_links":{"docs_url":""}}`).Settings.HelpLinks; got != nil {
		t.Errorf("links after clearing them all: %+v", got)
	}
}

func TestSiteHelpLinksRefusals(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	s := f.owner()
	site := f.siteID()
	for _, c := range []struct{ name, links, pointer string }{
		{"a plain http docs address", `{"docs_url":"http://docs.example.com"}`, "/settings/help_links/docs_url"},
		{"a script address", `{"status_url":"javascript:alert(1)"}`, "/settings/help_links/status_url"},
		{"a relative address", `{"contact_url":"/contact"}`, "/settings/help_links/contact_url"},
		{"an address past 500 characters", `{"docs_url":"https://example.com/` + strings.Repeat("a", 490) + `"}`, "/settings/help_links/docs_url"},
	} {
		rec := f.change(s, http.MethodPut, "/sites/"+site+"/settings", `{"settings":{"help_links":`+c.links+`},"reason":"r"}`, newKey())
		expectAdmin(t, c.name, rec, http.StatusBadRequest, codeInvalidRequest)
		fields := errorDetailOf(t, rec).Fields
		if fields == nil || len(*fields) == 0 || (*fields)[0].Pointer != c.pointer {
			t.Errorf("%s: fields %v, want %s", c.name, fields, c.pointer)
		}
	}
	if f.auditCount("site_settings.update") != "0" {
		t.Error("a refused change was audited")
	}
}

// TestAdminSessionTellsTheConsoleAddress: every signed-in admin of the site, with or without a platform permission, is
// told where the user console is: the site's enabled HTTPS console domain, not an address taken from the request. A site
// with no such domain says nothing.
func TestAdminSessionTellsTheConsoleAddress(t *testing.T) {
	t.Parallel()
	f := newAdminFixture(t)
	f.addUser("nobody@example.com", "")
	nobody := f.verified("nobody@example.com")
	got := f.readSession(nobody)
	if len(got.Permissions) != 0 || got.ConsoleUrl == nil || *got.ConsoleUrl != consoleOrigin {
		t.Errorf("a user with no platform permission: permissions %v, console URL %v, want %q", got.Permissions, got.ConsoleUrl, consoleOrigin)
	}
	if url := f.readSession(f.owner()).ConsoleUrl; url == nil || *url != consoleOrigin {
		t.Errorf("the owner: console URL %v, want %q", url, consoleOrigin)
	}
	// A disabled console domain is no address to send an admin to.
	f.run("UPDATE accounts.site_domains SET disabled_at = now() WHERE surface = 'console'")
	restarted := f.restarted()
	if url := restarted.readSession(nobody).ConsoleUrl; url != nil {
		t.Errorf("with the console domain disabled the console URL is %q, want none", *url)
	}
}

// TestGetSiteCarriesTheHelpLinks: the console's public site answer carries the links the admin stored, and leaves out
// the ones that are not set, which the console shows as its default or not at all.
func TestGetSiteCarriesTheHelpLinks(t *testing.T) {
	t.Parallel()
	f := newConsoleFixture(t)
	read := func() consoleapi.Site {
		rec := f.do(http.MethodGet, "/site", "", atHost(consoleHost))
		expect(t, "the site", rec, http.StatusOK, "")
		var body consoleapi.Site
		decode(t, rec, &body)
		return body
	}
	if body := read(); body.DocsUrl != nil || body.StatusUrl != nil || body.ContactUrl != nil {
		t.Errorf("a site that sets none: %v %v %v", body.DocsUrl, body.StatusUrl, body.ContactUrl)
	}
	site := accounts.SiteID(uuid.MustParse(f.text("SELECT id::text FROM accounts.sites WHERE is_main")))
	if err := f.db.Tx(t.Context(), pg.PlatformScope(), func(tx pg.Tx) error {
		return f.svc.SetSiteSettings(t.Context(), tx, audit.System("test"), site, accounts.SiteSettings{
			Help: accounts.HelpLinks{Docs: "https://docs.example.com", Contact: "mailto:help@example.com"},
		}, "test")
	}); err != nil {
		t.Fatal(err)
	}
	if err := f.svc.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	body := read()
	if body.DocsUrl == nil || *body.DocsUrl != "https://docs.example.com" || body.ContactUrl == nil || *body.ContactUrl != "mailto:help@example.com" || body.StatusUrl != nil {
		t.Errorf("the links: docs %v, status %v, contact %v", body.DocsUrl, body.StatusUrl, body.ContactUrl)
	}
}
