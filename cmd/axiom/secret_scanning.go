package main

import (
	"net/http"

	"axiom/internal/accounts"
)

// withSecretScanning mounts GitHub's secret scanning partner endpoint on the public listener. GitHub is not a console
// user, so the route bypasses the console's guard and authenticates by GitHub's signature instead
// (accounts.Service.SecretScanning); every other path goes to next.
func withSecretScanning(next, scanning http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.Handle(accounts.SecretScanningPath, scanning)
	mux.Handle("/", next)
	return mux
}
