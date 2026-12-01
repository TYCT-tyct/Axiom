package accounts

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"
	"uuid"

	"axiom/internal/platform/audit"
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

	scanBodyMax    = 1 << 20
	maxLeakReports = 1000             // matches in one request; more is 413
	scanDeadline   = 10 * time.Second // GitHub wants an answer within 15 seconds
)

var (
	leakSource = regexp.MustCompile(`^[a-z_]{1,40}$`)
	// leakHost is a host name and leakName an owner or repository name: what is kept of a reported address must match.
	leakHost = regexp.MustCompile(`^[a-z0-9.-]{1,253}$`)
	leakName = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,100}$`)
	// keyBody is the part of a key that is secret: 43 random and 6 checksum base62 characters. The prefix before it is
	// public, and it is the same on every key of a site.
	keyBody = regexp.MustCompile(`[0-9A-Za-z]{49}`)
)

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
// is logged or stored: only its hash is looked up. githubToken, when not empty, authenticates the fetches of GitHub's
// signing keys, which are otherwise anonymous and limited per address.
func (s *Service) SecretScanning(logger *slog.Logger, githubToken string) http.Handler {
	return &scanEndpoint{service: s, keys: &githubKeys{exit: s.exit, now: s.now, token: githubToken}, logger: logger}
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
	if len(reports) > maxLeakReports {
		http.Error(w, "too many reports", http.StatusRequestEntityTooLarge)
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
// status to refuse with: 401 for a missing or wrong signature or a key identifier GitHub's list does not hold, 503 when
// GitHub's keys cannot be had or are too old to trust, 413 for a body over scanBodyMax.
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

// leakFinding is a key and the first report of it in a request.
type leakFinding struct {
	key    issuedKey
	report leakReport
}

// reportLeaks looks every well-formed token up by its hash under each hash version and returns a label per report:
// true_positive for a key we issued, whatever has become of it, since it was a real credential, and false_positive for
// anything else. For each distinct key found it writes an audit entry, and for each that can still be used (not deleted,
// not expired) a notice for the account's active users who have the reminder on, one per key and day: the same key found
// in fifty places at once is one mail, and found again tomorrow another. All of it commits together, so GitHub, which
// sends a report again when it is not answered, never finds half of one recorded.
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
		var findings []leakFinding
		seen := map[uuid.UUID]bool{}
		for i, rep := range reports {
			key, ok := firstIssued(issued, hashes[i])
			if !ok {
				continue
			}
			labels[i] = "true_positive"
			if !seen[key.id] {
				seen[key.id] = true
				findings = append(findings, leakFinding{key, rep})
			}
		}
		return recordLeaks(ctx, tx, now, findings)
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

// recordLeaks writes an audit entry for each finding and, in one statement, the notices of the findings whose key can
// still be used.
func recordLeaks(ctx context.Context, tx pg.Tx, now time.Time, findings []leakFinding) error {
	var sites, accounts []uuid.UUID
	var sources, details []string
	day := now.UTC().Format(time.DateOnly)
	for _, f := range findings {
		source := f.report.Source
		if !leakSource.MatchString(source) {
			source = "unknown"
		}
		if err := audit.Record(ctx, tx, audit.Event{
			Actor: audit.System("accounts.key_leak"), Action: "api_key.leak_reported",
			Target: audit.Target{Module: "accounts", Kind: "api_key", ID: KeyID(f.key.id).TypeID(), Site: f.key.site, Account: f.key.account},
			Detail: map[string]any{"provider": "github", "source": source, "live": f.key.live},
		}); err != nil {
			return err
		}
		if f.key.live {
			sites, accounts = append(sites, f.key.site), append(accounts, f.key.account)
			sources = append(sources, f.key.id.String()+":"+day)
			details = append(details, strings.Join([]string{f.key.name, f.key.last4, foundAt(f.report)}, "\n"))
		}
	}
	if len(sites) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,detail)
 SELECT n.site_id,n.account_id,u.id,n.source,'key_leaked',0,n.detail
 FROM unnest($1::uuid[],$2::uuid[],$3::text[],$4::text[]) n(site_id,account_id,source,detail)
 JOIN accounts.users u ON u.site_id=n.site_id AND u.account_id=n.account_id AND u.status='active'
 LEFT JOIN accounts.notification_preferences p ON p.user_id=u.id
 WHERE coalesce(p.key_leak,$5)
 ON CONFLICT(user_id,kind,source) DO NOTHING`, sites, accounts, sources, details, notificationDefaults().KeyLeak)
	return err
}

// foundAt is where a report says the key was found, for the notice, and no more than tells the user where to look: the
// address can hold the key itself in any spelling (in a file name, in a query, percent-encoded once or twice), and the
// notice is stored and mailed, so none of it is kept. A github.com address gives owner/repo, when both are plain names;
// any other address gives its host; an address that is neither gives nothing. keyBody runs over the result as a last
// guard.
func foundAt(rep leakReport) string {
	where := stripControl(rep.URL)
	for _, scheme := range []string{"https://", "http://"} {
		where = strings.TrimPrefix(where, scheme)
	}
	where, _, _ = strings.Cut(where, "#")
	where, _, _ = strings.Cut(where, "?")
	host, path, _ := strings.Cut(where, "/")
	host = strings.ToLower(host)
	if !leakHost.MatchString(host) || keyBody.MatchString(host) {
		return ""
	}
	found := host
	if host == "github.com" {
		owner, rest, _ := strings.Cut(path, "/")
		repo, _, _ := strings.Cut(rest, "/")
		if plainName(owner) && plainName(repo) {
			found = host + "/" + owner + "/" + repo
		}
	}
	return keyBody.ReplaceAllString("https://"+found, "[key]")
}

// plainName is an owner or repository name that is only a name: the allowed characters, and nothing shaped like a key.
func plainName(name string) bool { return leakName.MatchString(name) && !keyBody.MatchString(name) }
