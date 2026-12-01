package accounts_test

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"log/slog"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"testing"
	"time"

	"axiom/internal/accounts"
	"axiom/internal/platform/egress"
	"axiom/internal/platform/egresstest"
	"axiom/internal/platform/jsonx"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// githubFake is GitHub's public key endpoint and a signer with the keys it lists.
type githubFake struct {
	cert    *x509.Certificate
	server  *httptest.Server
	mu      sync.Mutex
	keys    map[string]*ecdsa.PrivateKey // by key identifier, the ones the endpoint lists
	hidden  map[string]*ecdsa.PrivateKey // keys that sign but are not listed
	fetches int
	auth    string        // the Authorization header of the last fetch
	hold    chan struct{} // when set, a fetch waits for it to be closed
	entered chan struct{} // receives one value when a fetch starts waiting
}

func newGitHubFake(t *testing.T) *githubFake {
	t.Helper()
	g := &githubFake{keys: map[string]*ecdsa.PrivateKey{}, hidden: map[string]*ecdsa.PrivateKey{}}
	g.add(t, "current", true)
	g.server = httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "api.github.com" || r.URL.Path != "/meta/public_keys/secret_scanning" {
			http.NotFound(w, r)
			return
		}
		g.mu.Lock()
		g.fetches++
		g.auth = r.Header.Get("Authorization")
		hold, entered := g.hold, g.entered
		g.mu.Unlock()
		if hold != nil {
			entered <- struct{}{}
			select {
			case <-hold:
			case <-r.Context().Done():
				return
			}
		}
		g.mu.Lock()
		defer g.mu.Unlock()
		var listed []map[string]any
		for id, key := range g.keys {
			der, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
			if err != nil {
				t.Error(err)
			}
			listed = append(listed, map[string]any{"key_identifier": id, "key": string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der})), "is_current": id == "current"})
		}
		raw, err := jsonx.MarshalCanonical(map[string]any{"public_keys": listed})
		if err != nil {
			t.Error(err)
		}
		_, _ = w.Write(raw) //nolint:errcheck // a test server
	}))
	var leaf tls.Certificate
	leaf, g.cert = selfSigned(t, []string{"api.github.com"})
	g.server.TLS = &tls.Config{Certificates: []tls.Certificate{leaf}, MinVersion: tls.VersionTLS12}
	g.server.StartTLS()
	t.Cleanup(g.server.Close)
	return g
}

func (g *githubFake) add(t *testing.T, id string, listed bool) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if listed {
		g.keys[id] = key
		return
	}
	g.hidden[id] = key
}

// holdFetches makes every fetch wait until the returned function is called, and signals on entered when one waits.
func (g *githubFake) holdFetches() (entered <-chan struct{}, release func()) {
	hold, in := make(chan struct{}), make(chan struct{}, 8)
	g.mu.Lock()
	g.hold, g.entered = hold, in
	g.mu.Unlock()
	var once sync.Once
	return in, func() { once.Do(func() { close(hold) }) }
}

func (g *githubFake) fetched() int {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.fetches
}

// sign is the signature GitHub sends for body: the key's ECDSA signature over its SHA-256, in ASN.1, as base64.
func (g *githubFake) sign(t *testing.T, id, body string) string {
	t.Helper()
	g.mu.Lock()
	key := g.keys[id]
	if key == nil {
		key = g.hidden[id]
	}
	g.mu.Unlock()
	digest := sha256.Sum256([]byte(body))
	sig, err := ecdsa.SignASN1(rand.Reader, key, digest[:])
	if err != nil {
		t.Fatal(err)
	}
	return base64.StdEncoding.EncodeToString(sig)
}

func selfSigned(t *testing.T, hosts []string) (tls.Certificate, *x509.Certificate) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{
		SerialNumber: big.NewInt(1), DNSNames: hosts, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(24 * time.Hour),
		IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature,
		ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}, leaf
}

// scanning is the handler on a node that reaches the fake as api.github.com, with the log it writes and a clock a test
// moves.
type scanning struct {
	handler  http.Handler
	service  *accounts.Service
	log      *bytes.Buffer
	clock    *clock
	github   *githubFake
	db       *pg.DB
	database pgtest.Database
	key      string // a live key of a1
}

func newScanning(t *testing.T) *scanning { return newScanningWithToken(t, "") }

func newScanningWithToken(t *testing.T, githubToken string) *scanning {
	t.Helper()
	db, database := open(t)
	g := newGitHubFake(t)
	exit := egress.NewForTesting(egresstest.Loopback(t, g.cert).Route("api.github.com", netip.MustParseAddrPort(g.server.Listener.Addr().String())))
	t.Cleanup(exit.CloseIdleConnections)
	c := &clock{now: time.Now()}
	s, err := accounts.NewService(db, accounts.Config{Platform: platform, Hashes: hashKeys(t, 1), Keyring: keyring(t), Now: c.Now, Egress: exit})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Load(t.Context(), slog.New(slog.DiscardHandler)); err != nil {
		t.Fatal(err)
	}
	var log bytes.Buffer
	return &scanning{
		handler: s.SecretScanning(slog.New(slog.NewTextHandler(&log, nil)), githubToken), service: s, log: &log, clock: c, github: g, db: db, database: database,
		key: createKey(t, db, s),
	}
}

// post sends a request as GitHub does, signed with the fake's key id unless id is empty.
func (x *scanning) post(t *testing.T, body, id, signature string) *httptest.ResponseRecorder {
	t.Helper()
	return x.postIn(t.Context(), t, body, id, signature)
}

// postIn is post on a context the test controls, such as one that is cancelled.
func (x *scanning) postIn(ctx context.Context, t *testing.T, body, id, signature string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequestWithContext(ctx, http.MethodPost, accounts.SecretScanningPath, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	if id != "" {
		r.Header.Set("Github-Public-Key-Identifier", id)
	}
	if signature != "" {
		r.Header.Set("Github-Public-Key-Signature", signature)
	}
	w := httptest.NewRecorder()
	x.handler.ServeHTTP(w, r)
	return w
}

// signed is post with a valid signature of body.
func (x *scanning) signed(t *testing.T, body string) *httptest.ResponseRecorder {
	t.Helper()
	return x.post(t, body, "current", x.github.sign(t, "current", body))
}
