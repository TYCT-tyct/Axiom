package accounts_test

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"fmt"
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
		defer g.mu.Unlock()
		g.fetches++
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

func newScanning(t *testing.T) *scanning {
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
		handler: s.SecretScanning(slog.New(slog.NewTextHandler(&log, nil))), service: s, log: &log, clock: c, github: g, db: db, database: database,
		key: createKey(t, db, s),
	}
}

// post sends a request as GitHub does, signed with the fake's key id unless id is empty.
func (x *scanning) post(t *testing.T, body, id, signature string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequestWithContext(t.Context(), http.MethodPost, accounts.SecretScanningPath, strings.NewReader(body))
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

func report(token, where string) string {
	return fmt.Sprintf(`[{"token":%q,"type":"axiom_api_key","url":%q,"source":"commit"}]`, token, where)
}

const leakURL = "github.com/octocat/hello/blob/0123456789abcdef/config.txt"

// TestSecretScanningAuthenticatesGitHub: only a body signed by one of the keys GitHub publishes is read; an unsigned
// one, a wrong or altered signature, a key identifier GitHub does not list, and a signature that is not base64 are all
// refused before the token is looked at, and leave no notice.
func TestSecretScanningAuthenticatesGitHub(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	body := report(x.key, leakURL)
	other := report(x.key, "github.com/octocat/other")
	x.github.add(t, "unlisted", false)
	for _, c := range []struct {
		name, id, signature string
		body                string
		want                int
	}{
		{"valid", "current", x.github.sign(t, "current", body), body, http.StatusOK},
		{"no headers", "", "", body, http.StatusUnauthorized},
		{"no signature", "current", "", body, http.StatusUnauthorized},
		{"no key identifier", "", x.github.sign(t, "current", body), body, http.StatusUnauthorized},
		{"signature of another body", "current", x.github.sign(t, "current", other), body, http.StatusUnauthorized},
		{"altered body", "current", x.github.sign(t, "current", body), body + " ", http.StatusUnauthorized},
		{"not base64", "current", "!!!", body, http.StatusUnauthorized},
		{"not a signature", "current", base64.StdEncoding.EncodeToString([]byte("garbage")), body, http.StatusUnauthorized},
		{"key GitHub does not list", "unlisted", x.github.sign(t, "unlisted", body), body, http.StatusUnauthorized},
		{"identifier of another key", "current", x.github.sign(t, "unlisted", body), body, http.StatusUnauthorized},
	} {
		if c.want != http.StatusOK {
			// Each refusal is judged on its own: nothing from the earlier rows is left to be refused for.
			before := texts(t, x.db, platform, `SELECT count(*)::text FROM accounts.user_notices`)[0]
			w := x.post(t, c.body, c.id, c.signature)
			if w.Code != c.want || texts(t, x.db, platform, `SELECT count(*)::text FROM accounts.user_notices`)[0] != before {
				t.Errorf("%s: status %d, want %d (%s)", c.name, w.Code, c.want, w.Body)
			}
			continue
		}
		if w := x.post(t, c.body, c.id, c.signature); w.Code != c.want {
			t.Errorf("%s: status %d, want %d (%s)", c.name, w.Code, c.want, w.Body)
		}
	}
	if got := texts(t, x.db, platform, `SELECT count(*)::text FROM accounts.user_notices WHERE kind='key_leaked'`)[0]; got != "1" {
		t.Errorf("%s notices after the one valid report", got)
	}
}

// TestSecretScanningLabelsAndNotifies: a live key makes a notice with where it was found and an audit entry, and is a
// true positive; a made-up, malformed, unknown, deleted or expired key is answered too, with no notice for a key that
// cannot be used; the answer keeps the order and types of the request.
func TestSecretScanningLabelsAndNotifies(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	unknown := accounts.NewKeyText("sk-ax-v1-") // well formed, never issued
	body := fmt.Sprintf(`[{"token":%q,"type":"axiom_api_key","url":%q,"source":"commit"},{"token":%q,"type":"axiom_api_key","url":"","source":"content"},{"token":"sk-ax-v1-short","type":"axiom_api_key","url":"","source":"issue_comment"},{"token":%q,"type":"other_type","url":"","source":"npm"}]`,
		x.key, leakURL, unknown, x.key)
	w := x.signed(t, body)
	if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("status %d %s: %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
	var answer []struct {
		TokenRaw  string `json:"token_raw"`
		TokenType string `json:"token_type"`
		Label     string `json:"label"`
	}
	if err := jsonx.Unmarshal(w.Body.Bytes(), &answer); err != nil {
		t.Fatal(err)
	}
	want := []struct{ token, typ, label string }{
		{x.key, "axiom_api_key", "true_positive"},
		{unknown, "axiom_api_key", "false_positive"},
		{"sk-ax-v1-short", "axiom_api_key", "false_positive"},
		{x.key, "other_type", "true_positive"},
	}
	if len(answer) != len(want) {
		t.Fatalf("answer %s", w.Body)
	}
	for i, c := range want {
		if answer[i].TokenRaw != c.token || answer[i].TokenType != c.typ || answer[i].Label != c.label {
			t.Errorf("answer[%d] = %+v, want %+v", i, answer[i], c)
		}
	}
	x.checkLeakNotice(t)
}

// checkLeakNotice: the one notice a report made, and the audit entries of the two reports of the live key.
func (x *scanning) checkLeakNotice(t *testing.T) {
	t.Helper()
	if got := texts(t, x.db, platform, `SELECT kind||'|'||account_id||'|'||user_id||'|'||replace(detail,E'\n','/') FROM accounts.user_notices`); len(got) != 1 ||
		got[0] != "key_leaked|"+a1.String()+"|"+u1.String()+"|Test/"+x.key[len(x.key)-4:]+"/"+leakURL {
		t.Fatalf("notices: %q", got)
	}
	audit := texts(t, x.db, platform, `SELECT action||'|'||actor_kind||'|'||detail::text FROM platform.audit_log WHERE action='api_key.leak_reported'`)
	if len(audit) != 2 || !strings.Contains(audit[0], `"live": true`) || strings.Contains(audit[0], leakURL) {
		t.Fatalf("audit: %q", audit)
	}
}

// TestSecretScanningOneNoticePerKeyAndDay: the same key reported again the same day is one notice; the next day it is
// another.
func TestSecretScanningOneNoticePerKeyAndDay(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	x.signed(t, report(x.key, leakURL))
	x.signed(t, report(x.key, "github.com/octocat/elsewhere"))
	if got := texts(t, x.db, platform, `SELECT count(*)::text FROM accounts.user_notices`)[0]; got != "1" {
		t.Errorf("%s notices after a second report the same day", got)
	}
	x.clock.Advance(25 * time.Hour)
	x.signed(t, report(x.key, "github.com/octocat/elsewhere"))
	if got := texts(t, x.db, platform, `SELECT count(*)::text FROM accounts.user_notices`)[0]; got != "2" {
		t.Errorf("%s notices after a report the next day", got)
	}
}

// TestSecretScanningUnusableKeys: a key that is deleted or past its expiry is still a real credential, so it is a true
// positive and is audited, but nobody is told; a disabled key can be switched on again, so its owner is told; and a
// user who turned the switch off is not told of a live one.
func TestSecretScanningUnusableKeys(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	for _, c := range []struct {
		name, set string
		off       bool
		notices   string
	}{
		{"live", "status='active'", false, "1"},
		{"deleted", "deleted_at=now()", false, "0"},
		{"expired", "expires_at=now()-interval '1 hour'", false, "0"},
		{"disabled", "status='disabled'", false, "1"},
		{"switch off", "status='active'", true, "0"},
	} {
		if err := pgtest.Run(t.Context(), x.database.Superuser, ids.Replace(`DELETE FROM accounts.user_notices;
DELETE FROM accounts.notification_preferences;
UPDATE accounts.api_keys SET status='active', deleted_at=NULL, expires_at=NULL WHERE name='Test';
UPDATE accounts.api_keys SET `+c.set+` WHERE name='Test'`)); err != nil {
			t.Fatal(err)
		}
		if c.off {
			off := false
			noticeTx(t, x.db, func(tx pg.Tx) error {
				return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, u1, accounts.NotificationPreferences{Language: "en"}, accounts.OptionalSwitches{KeyLeak: &off})
			})
		}
		w := x.signed(t, report(x.key, leakURL))
		if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"label":"true_positive"`) {
			t.Errorf("%s: %d %s", c.name, w.Code, w.Body)
		}
		if got := texts(t, x.db, platform, `SELECT count(*)::text FROM accounts.user_notices WHERE kind='key_leaked'`)[0]; got != c.notices {
			t.Errorf("%s: %s notices, want %s", c.name, got, c.notices)
		}
	}
	if got := texts(t, x.db, platform, `SELECT count(*)::text FROM platform.audit_log WHERE action='api_key.leak_reported'`)[0]; got != "5" {
		t.Errorf("%s audit entries for five reports", got)
	}
}

// TestSecretScanningNeverKeepsTheToken: the token appears in the answer to GitHub and nowhere else: not in the
// notices, the audit log or the log of the handler, whether the report was true, false, refused or malformed.
func TestSecretScanningNeverKeepsTheToken(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	unknown := accounts.NewKeyText("sk-ax-v1-")
	for _, body := range []string{report(x.key, leakURL), report(unknown, leakURL), `{"token":"` + x.key + `"`, `[{"token":"` + x.key + `","type":1}]`} {
		x.signed(t, body)
		x.post(t, body, "current", "AAAA")
	}
	for _, token := range []string{x.key, unknown} {
		for _, table := range []string{"accounts.user_notices", "platform.audit_log", "platform.mail_outbox"} {
			if got := texts(t, x.db, platform, `SELECT count(*)::text FROM `+table+` t WHERE t::text LIKE '%`+token+`%'`)[0]; got != "0" {
				t.Errorf("%s holds the token", table)
			}
		}
		if strings.Contains(x.log.String(), token) {
			t.Errorf("the log holds the token: %s", x.log)
		}
	}
}

// TestSecretScanningKeyCache: GitHub's keys are fetched once and kept; a key identifier that is not among them makes at
// most one fetch a minute, so an unauthenticated sender cannot make this node ask GitHub for each request.
func TestSecretScanningKeyCache(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	body := report(x.key, leakURL)
	for range 3 {
		if w := x.signed(t, body); w.Code != http.StatusOK {
			t.Fatalf("status %d", w.Code)
		}
	}
	if got := x.github.fetched(); got != 1 {
		t.Fatalf("%d fetches for three requests", got)
	}
	x.clock.Advance(time.Minute + time.Second)
	for range 3 {
		if w := x.post(t, body, "rotated", "AAAA"); w.Code != http.StatusUnauthorized {
			t.Fatalf("unknown identifier: status %d", w.Code)
		}
	}
	if got := x.github.fetched(); got != 2 {
		t.Fatalf("%d fetches after three requests with an unknown identifier, want one more", got)
	}
	// GitHub rotates: the new key shows up once the minute is over.
	x.github.add(t, "rotated", true)
	if w := x.post(t, body, "rotated", x.github.sign(t, "rotated", body)); w.Code != http.StatusUnauthorized {
		t.Fatalf("a rotated key was believed before the node looked again: %d", w.Code)
	}
	x.clock.Advance(time.Minute + time.Second)
	if w := x.post(t, body, "rotated", x.github.sign(t, "rotated", body)); w.Code != http.StatusOK {
		t.Fatalf("a rotated key was not believed after the node looked again: %d", w.Code)
	}
}

// TestSecretScanningRefusesWhatItCannotRead: only POST is answered, a signed body that is not a list of reports is a
// 400, and a node that cannot reach GitHub answers 503 so GitHub tries again, rather than 401.
func TestSecretScanningRefusesWhatItCannotRead(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	for _, c := range []struct {
		body string
		want int
	}{{`{}`, 400}, {`not json`, 400}, {`[{"token":1}]`, 400}, {``, 400}, {strings.Repeat("a", 1<<20+1), http.StatusRequestEntityTooLarge}} {
		if w := x.signed(t, c.body); w.Code != c.want {
			t.Errorf("body %.20q: status %d, want %d", c.body, w.Code, c.want)
		}
	}
	r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, accounts.SecretScanningPath, nil)
	w := httptest.NewRecorder()
	x.handler.ServeHTTP(w, r)
	if w.Code != http.StatusMethodNotAllowed {
		t.Errorf("GET: status %d", w.Code)
	}
	x.github.server.Close()
	y := &scanning{handler: x.handler, github: x.github}
	if w := y.post(t, report(x.key, leakURL), "current", x.github.sign(t, "current", report(x.key, leakURL))); w.Code != http.StatusOK {
		t.Errorf("a key already cached still verifies when GitHub is down: %d", w.Code)
	}
	x.clock.Advance(2 * time.Minute)
	if w := y.post(t, report(x.key, leakURL), "rotated", "AAAA"); w.Code != http.StatusServiceUnavailable {
		t.Errorf("an unknown identifier with GitHub down: %d, want 503", w.Code)
	}
}
