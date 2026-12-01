package accounts

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/egress"
	"axiom/internal/platform/jsonx"
	"axiom/internal/platform/pg"
)

// GitHub's secret scanning partner program (https://docs.github.com/en/code-security/tutorials/secret-scanning-partner-program):
// GitHub POSTs a JSON array of matches, {token, type, url, source}, signed with ECDSA P-256 over the SHA-256 of the raw
// body (headers Github-Public-Key-Identifier and Github-Public-Key-Signature, the signature ASN.1 in base64), and the
// partner answers with the feedback format, [{token_raw, token_type, label}], labelled true_positive or
// false_positive. The keys it signs with are listed at githubKeysURL.
const (
	// SecretScanningPath is where the public listener serves the partner endpoint; the URL given to GitHub is a domain
	// of the main site's API plus this path.
	SecretScanningPath = "/api/accounts/v1/secret-scanning/github"

	githubKeysURL = "https://api.github.com/meta/public_keys/secret_scanning"
	// githubKeysTTL is how long a fetched list is trusted; githubKeysGap the least time between two fetches, so a
	// sender with a key identifier we do not know cannot make this node ask GitHub for each request.
	githubKeysTTL = time.Hour
	githubKeysGap = time.Minute

	scanBodyMax  = 1 << 20
	scanDeadline = 10 * time.Second // GitHub wants an answer within 15 seconds
	maxLeakURL   = 500              // characters of the address a notice keeps
)

var (
	errGitHubKeysUnavailable = errors.New("accounts: GitHub's signing keys could not be fetched")
	errGitHubKeyUnknown      = errors.New("accounts: the key identifier is not one of GitHub's")
	leakSource               = regexp.MustCompile(`^[a-z_]{1,40}$`)
)

// githubKeys is GitHub's list of signing keys, fetched on demand and kept.
type githubKeys struct {
	exit *egress.Client
	now  func() time.Time

	mu      sync.Mutex // held across a fetch: concurrent requests share one
	keys    map[string]*ecdsa.PublicKey
	fetched time.Time // when keys was fetched
	tried   time.Time // when a fetch was last started
	failed  bool      // whether that fetch failed
}

// get returns the key GitHub calls id. A key is believed for githubKeysTTL; one not in the list asks GitHub again, at
// most once per githubKeysGap. When GitHub cannot be reached, a key already known is still believed (a stale list only
// fails to know a new key) and an unknown one is errGitHubKeysUnavailable, which the endpoint answers 503 so that GitHub
// sends the report again.
func (g *githubKeys) get(ctx context.Context, id string) (*ecdsa.PublicKey, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.now()
	if k, ok := g.keys[id]; ok && now.Sub(g.fetched) < githubKeysTTL {
		return k, nil
	}
	if now.Sub(g.tried) >= githubKeysGap {
		g.tried = now
		keys, err := g.fetch(ctx)
		g.failed = err != nil
		if err == nil {
			g.keys, g.fetched = keys, now
		}
	}
	if k, ok := g.keys[id]; ok {
		return k, nil
	}
	if g.failed {
		return nil, errGitHubKeysUnavailable
	}
	return nil, errGitHubKeyUnknown
}

func (g *githubKeys) fetch(ctx context.Context) (map[string]*ecdsa.PublicKey, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, githubKeysURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := g.exit.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close() //nolint:errcheck // the answer is read in full or the fetch has failed
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GitHub answered %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
	if err != nil {
		return nil, err
	}
	var listed struct {
		PublicKeys []struct {
			Identifier string `json:"key_identifier"`
			Key        string `json:"key"`
		} `json:"public_keys"`
	}
	if err = jsonx.Unmarshal(raw, &listed); err != nil {
		return nil, err
	}
	keys := map[string]*ecdsa.PublicKey{}
	for _, k := range listed.PublicKeys {
		if key := parseECDSAKey(k.Key); key != nil && k.Identifier != "" {
			keys[k.Identifier] = key
		}
	}
	if len(keys) == 0 {
		return nil, errors.New("GitHub listed no usable key")
	}
	return keys, nil
}

// parseECDSAKey reads a PEM public key, and is nil for anything but a P-256 key.
func parseECDSAKey(text string) *ecdsa.PublicKey {
	block, _ := pem.Decode([]byte(text))
	if block == nil {
		return nil
	}
	parsed, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return nil
	}
	key, ok := parsed.(*ecdsa.PublicKey)
	if !ok || key.Curve != elliptic.P256() {
		return nil
	}
	return key
}

// validSignature reports whether signature, the base64 of an ASN.1 ECDSA signature, is key's over the SHA-256 of body.
func validSignature(key *ecdsa.PublicKey, body []byte, signature string) bool {
	der, err := base64.StdEncoding.DecodeString(signature)
	if err != nil {
		return false
	}
	digest := sha256.Sum256(body)
	return ecdsa.VerifyASN1(key, digest[:], der)
}

// leakReport is one match GitHub found.
type leakReport struct {
	Token  string `json:"token"`
	Type   string `json:"type"`
	URL    string `json:"url"`
	Source string `json:"source"`
}

// leakAnswer is the feedback GitHub takes in reply.
type leakAnswer struct {
	TokenRaw  string `json:"token_raw"`
	TokenType string `json:"token_type"`
	Label     string `json:"label"`
}

// SecretScanning is the endpoint GitHub's secret scanning posts the API keys it finds in public to. Authentication is
// GitHub's signature alone, checked before the body is read as JSON, so there is no session, cookie or CSRF token and
// the caller mounts it outside the console's guard. A key we issued gets a notice for its account's users and an audit
// entry, and the answer says so; the key itself is left as it is (docs/security.md「泄露的 key」). Nothing about a token
// is logged or stored: only its hash is looked up.
func (s *Service) SecretScanning(logger *slog.Logger) http.Handler {
	return &scanEndpoint{service: s, keys: &githubKeys{exit: s.exit, now: s.now}, logger: logger}
}

type scanEndpoint struct {
	service *Service
	keys    *githubKeys
	logger  *slog.Logger
}

func (e *scanEndpoint) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		http.Error(w, "POST only", http.StatusMethodNotAllowed)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), scanDeadline)
	defer cancel()
	body, status := e.signedBody(ctx, w, r)
	if status != http.StatusOK {
		http.Error(w, http.StatusText(status), status)
		return
	}
	var reports []leakReport
	if err := jsonx.Unmarshal(body, &reports); err != nil {
		http.Error(w, "not a list of reports", http.StatusBadRequest)
		return
	}
	labels, err := e.service.reportLeaks(ctx, reports)
	if err != nil {
		e.logger.ErrorContext(ctx, "accounts: key leak reports were not recorded", "err", err)
		http.Error(w, "not recorded", http.StatusInternalServerError)
		return
	}
	answer := make([]leakAnswer, len(reports))
	for i, rep := range reports {
		answer[i] = leakAnswer{TokenRaw: rep.Token, TokenType: rep.Type, Label: labels[i]}
	}
	encoded, err := jsonx.MarshalCanonical(answer)
	if err != nil {
		http.Error(w, "not encoded", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(encoded) //nolint:errcheck // GitHub went away; it sends the report again if it wants the answer
}

// signedBody reads the request's body and returns it with 200 when GitHub's signature holds for it, and otherwise the
// status to refuse with: 401 for a missing or wrong signature or a key identifier GitHub does not list, 503 when
// GitHub's keys cannot be had, 413 for a body over scanBodyMax.
func (e *scanEndpoint) signedBody(ctx context.Context, w http.ResponseWriter, r *http.Request) ([]byte, int) {
	id, signature := r.Header.Get("Github-Public-Key-Identifier"), r.Header.Get("Github-Public-Key-Signature")
	if id == "" || signature == "" {
		return nil, http.StatusUnauthorized
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, scanBodyMax))
	if err != nil {
		if limit, ok := errors.AsType[*http.MaxBytesError](err); ok && limit.Limit == scanBodyMax {
			return nil, http.StatusRequestEntityTooLarge
		}
		return nil, http.StatusBadRequest
	}
	key, err := e.keys.get(ctx, id)
	if errors.Is(err, errGitHubKeysUnavailable) {
		e.logger.WarnContext(ctx, "accounts: secret scanning cannot verify a report", "err", err)
		return nil, http.StatusServiceUnavailable
	}
	if err != nil || !validSignature(key, body, signature) {
		return nil, http.StatusUnauthorized
	}
	return body, http.StatusOK
}

// issuedKey is a key of ours that a report named, as far as the notice and the audit entry need to know it.
type issuedKey struct {
	id, site, account uuid.UUID
	name, last4       string
	live              bool // not deleted and not past its expiry
}

// reportLeaks looks every well-formed token up by its hash under each hash version and returns a label per report:
// true_positive for a key we issued, whatever has become of it, since it was a real credential, and false_positive for
// anything else. For each key found it writes an audit entry, and for each that can still be used (not deleted, not
// expired) a notice for the account's active users who have the reminder on, one per key and day: the same key found in
// fifty places at once is one mail, and found again tomorrow another. All of it commits together, so GitHub, which sends
// a report again when it is not answered, never finds half of one recorded.
func (s *Service) reportLeaks(ctx context.Context, reports []leakReport) ([]string, error) {
	labels := make([]string, len(reports))
	hashes := make([][][]byte, len(reports)) // per report, its hash under each version
	var all [][]byte
	for i, rep := range reports {
		labels[i] = "false_positive"
		hashes[i] = s.tokenHashes(rep.Token)
		all = append(all, hashes[i]...)
	}
	if len(all) == 0 {
		return labels, nil
	}
	now := s.now()
	err := s.db.Tx(ctx, s.platform, func(tx pg.Tx) error {
		issued, err := issuedKeys(ctx, tx, all, now)
		if err != nil {
			return err
		}
		for i, rep := range reports {
			key, ok := firstIssued(issued, hashes[i])
			if !ok {
				continue
			}
			labels[i] = "true_positive"
			if err = recordLeak(ctx, tx, now, rep, key); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("record key leaks: %w", err)
	}
	return labels, nil
}

// tokenHashes is the hash of token under each hash version, and none for a text that cannot be a key.
func (s *Service) tokenHashes(token string) [][]byte {
	if !wellFormedKey(token) {
		return nil
	}
	hashes := make([][]byte, len(s.versions))
	for i, v := range s.versions {
		h := s.hashes.Sum(v, []byte(token))
		hashes[i] = h[:]
	}
	return hashes
}

func firstIssued(issued map[string]issuedKey, hashes [][]byte) (issuedKey, bool) {
	for _, h := range hashes {
		if key, ok := issued[string(h)]; ok {
			return key, true
		}
	}
	return issuedKey{}, false
}

// issuedKeys reads the keys whose hash is one of hashes, by that hash.
func issuedKeys(ctx context.Context, tx pg.Tx, hashes [][]byte, now time.Time) (map[string]issuedKey, error) {
	rows, err := tx.Query(ctx, `SELECT secret_hash,id,site_id,account_id,regexp_replace(name,'[[:cntrl:]]','','g'),last4,deleted_at IS NULL AND (expires_at IS NULL OR expires_at>$2)
 FROM accounts.api_keys WHERE secret_hash=ANY($1)`, hashes, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	issued := map[string]issuedKey{}
	for rows.Next() {
		var hash []byte
		var k issuedKey
		if err = rows.Scan(&hash, &k.id, &k.site, &k.account, &k.name, &k.last4, &k.live); err != nil {
			return nil, err
		}
		issued[string(hash)] = k
	}
	return issued, rows.Err()
}

// recordLeak writes the audit entry of a report of key, and its notice when the key can still be used.
func recordLeak(ctx context.Context, tx pg.Tx, now time.Time, rep leakReport, key issuedKey) error {
	source := rep.Source
	if !leakSource.MatchString(source) {
		source = "unknown"
	}
	if err := audit.Record(ctx, tx, audit.Event{
		Actor: audit.System("accounts.key_leak"), Action: "api_key.leak_reported",
		Target: audit.Target{Module: "accounts", Kind: "api_key", ID: KeyID(key.id).TypeID(), Site: key.site, Account: key.account},
		Detail: map[string]any{"provider": "github", "source": source, "live": key.live},
	}); err != nil || !key.live {
		return err
	}
	where := []rune(stripControl(rep.URL))
	if len(where) > maxLeakURL {
		where = where[:maxLeakURL]
	}
	_, err := tx.Exec(ctx, `INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,detail)
 SELECT $1,$2,u.id,$3,'key_leaked',0,$4
 FROM accounts.users u LEFT JOIN accounts.notification_preferences p ON p.user_id=u.id
 WHERE u.site_id=$1 AND u.account_id=$2 AND u.status='active' AND coalesce(p.key_leak,$5)
 ON CONFLICT(user_id,kind,source) DO NOTHING`, key.site, key.account, key.id.String()+":"+now.UTC().Format(time.DateOnly),
		strings.Join([]string{key.name, key.last4, string(where)}, "\n"), notificationDefaults().KeyLeak)
	return err
}
