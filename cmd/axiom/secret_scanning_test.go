package main

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"axiom/internal/accounts"
)

func TestSecretScanningBypassesOnlyConsoleAuthentication(t *testing.T) {
	scanning := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusAccepted) })
	console := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusUnauthorized) })
	routes := withSecretScanning(console, scanning)
	for _, tc := range []struct {
		path   string
		status int
	}{
		{accounts.SecretScanningPath, 202},
		{accounts.SecretScanningPath + "/other", 401},
		{"/api/console/v1/me", 401},
	} {
		rw := httptest.NewRecorder()
		routes.ServeHTTP(rw, httptest.NewRequestWithContext(t.Context(), http.MethodPost, tc.path, nil))
		if rw.Code != tc.status {
			t.Errorf("POST %s = %d, want %d", tc.path, rw.Code, tc.status)
		}
	}
}
