package main

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"axiom/internal/accounts"
)

type hostSurfaces map[string]accounts.Surface

func (h hostSurfaces) SiteForHost(host string) (accounts.Site, accounts.Surface, error) {
	s, ok := h[host]
	if !ok {
		return accounts.Site{}, "", accounts.ErrUnknownHost
	}
	return accounts.Site{ConsoleBase: "https://console.example"}, s, nil
}

// TestAPIHostPagesRedirectToTheConsole: a page of the website or console asked for on a site's API domain is sent to
// the console origin with its path and query; calls, other methods and other hosts are left to the routes.
func TestAPIHostPagesRedirectToTheConsole(t *testing.T) {
	t.Parallel()
	hosts := hostSurfaces{"api.example": accounts.API, "console.example": accounts.Console}
	cases := []struct {
		name, method, host, target, location string
	}{
		{"page keeps path and query", "GET", "api.example", "/console/sign-in?next=%2Fkeys", "https://console.example/console/sign-in?next=%2Fkeys"},
		{"site home", "HEAD", "api.example", "/", "https://console.example/"},
		{"a model call", "GET", "api.example", "/v1/models", ""},
		{"the console API", "GET", "api.example", "/api/console/v1/version", ""},
		{"a post", "POST", "api.example", "/console/sign-in", ""},
		{"console host", "GET", "console.example", "/console/sign-in", ""},
		{"unknown host", "GET", "other.example", "/", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			served := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) })
			// The routes the API claims sit beside the pages, as in servedRoutes and withModelCalls: the redirect
			// covers only what reaches the pages.
			routes := http.NewServeMux()
			routes.Handle("/v1/", served)
			routes.Handle("/api/", served)
			routes.Handle("/", sendAPIHostToConsole(hosts, served))
			req := httptest.NewRequestWithContext(t.Context(), c.method, c.target, nil)
			req.Host = c.host
			rec := httptest.NewRecorder()
			routes.ServeHTTP(rec, req)
			if c.location == "" {
				if rec.Code != http.StatusTeapot {
					t.Errorf("status %d, want the routes' own answer", rec.Code)
				}
				return
			}
			if rec.Code != http.StatusPermanentRedirect || rec.Header().Get("Location") != c.location {
				t.Errorf("got %d %q, want 308 %q", rec.Code, rec.Header().Get("Location"), c.location)
			}
		})
	}
}

// A request in asterisk form names no page; the redirect still names the console origin and a path, so the target's
// host is never extended by what the request wrote.
func TestAPIHostRedirectOfTheAsteriskFormStaysOnTheConsole(t *testing.T) {
	t.Parallel()
	hosts := hostSurfaces{"api.example": accounts.API}
	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "*", nil)
	req.Host = "api.example"
	rec := httptest.NewRecorder()
	sendAPIHostToConsole(hosts, http.NotFoundHandler()).ServeHTTP(rec, req)
	if got := rec.Header().Get("Location"); rec.Code != http.StatusPermanentRedirect || got != "https://console.example/" {
		t.Errorf("got %d %q, want 308 to the console root", rec.Code, got)
	}
}
