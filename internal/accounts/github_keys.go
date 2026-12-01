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
	"net/http"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"axiom/internal/platform/egress"
	"axiom/internal/platform/jsonx"
)

const (
	githubKeysURL = "https://api.github.com/meta/public_keys/secret_scanning"
	// githubKeysTTL is how long a fetched list is trusted outright. After it a key is looked up again, and one that
	// GitHub cannot be asked about is still believed for githubKeysStale more, then no longer: a key GitHub took back
	// because its private half leaked must not be accepted for ever by a node that cannot reach GitHub.
	githubKeysTTL   = time.Hour
	githubKeysStale = 24 * time.Hour
	// githubKeysGap is the least time between the end of one fetch and the start of the next on this node, so senders
	// of key identifiers we do not know cannot make it ask GitHub for each request.
	githubKeysGap = time.Minute
	// githubFetchTimeout bounds a fetch, which runs for every request waiting on it and so is not the deadline of any one.
	githubFetchTimeout = 10 * time.Second
)

var (
	// errGitHubKeysUnavailable is a list that cannot be had or trusted now; the endpoint answers 503 so GitHub sends the
	// report again. errGitHubKeyUnknown is an identifier a list fetched for this very request does not hold.
	errGitHubKeysUnavailable = errors.New("accounts: GitHub's signing keys cannot be had")
	errGitHubKeyUnknown      = errors.New("accounts: the key identifier is not one of GitHub's")
)

// refreshOutcome is what a call to refresh found.
type refreshOutcome int

const (
	refreshSkipped refreshOutcome = iota // the last fetch ended less than githubKeysGap ago
	refreshFailed
	refreshed
)

// githubKeys is GitHub's list of signing keys, fetched on demand and kept.
type githubKeys struct {
	exit  *egress.Client
	now   func() time.Time
	token string // an optional GitHub token, which lifts the anonymous limit of 60 requests an hour per address

	refreshes singleflight.Group // one fetch at a time, whoever is waiting

	mu        sync.Mutex // guards the fields below, and is never held across a fetch
	keys      map[string]*ecdsa.PublicKey
	fetched   time.Time // when keys was fetched
	attempted time.Time // when the last fetch ended, whether or not it worked
}

// get returns the key GitHub calls id, and which refusal to give when there is none. A key is believed outright for
// githubKeysTTL, and for githubKeysStale more only while a fetch cannot replace it. Anything else asks GitHub, once at a
// time and at most once per githubKeysGap: an identifier absent from the list that fetch returned is unknown (401); one
// absent from an older list is only "not yet" (503), because GitHub may have published its key since, and sends the
// report again.
func (g *githubKeys) get(ctx context.Context, id string) (*ecdsa.PublicKey, error) {
	if key, age, ok := g.lookup(id); ok && age < githubKeysTTL {
		return key, nil
	}
	outcome := g.refresh(ctx)
	key, age, ok := g.lookup(id)
	switch {
	case ok && age < githubKeysTTL+githubKeysStale:
		return key, nil
	case ok || outcome != refreshed:
		return nil, errGitHubKeysUnavailable
	}
	return nil, errGitHubKeyUnknown
}

func (g *githubKeys) lookup(id string) (key *ecdsa.PublicKey, age time.Duration, ok bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	key, ok = g.keys[id]
	return key, g.now().Sub(g.fetched), ok
}

// refresh fetches the list unless one ended a moment ago. The fetch runs on a context of its own, so a request that goes
// away neither fails it for the others nor leaves the cooldown behind it, and each caller waits only as long as its own
// context lasts.
func (g *githubKeys) refresh(ctx context.Context) refreshOutcome {
	done := g.refreshes.DoChan("keys", func() (any, error) { return g.fetchOnce(context.WithoutCancel(ctx)), nil })
	select {
	case <-ctx.Done():
		return refreshFailed
	case r := <-done:
		outcome, _ := r.Val.(refreshOutcome)
		return outcome
	}
}

func (g *githubKeys) fetchOnce(ctx context.Context) refreshOutcome {
	g.mu.Lock()
	skip := !g.attempted.IsZero() && g.now().Sub(g.attempted) < githubKeysGap
	g.mu.Unlock()
	if skip {
		return refreshSkipped
	}
	ctx, cancel := context.WithTimeout(ctx, githubFetchTimeout)
	defer cancel()
	keys, err := g.fetch(ctx)
	g.mu.Lock()
	defer g.mu.Unlock()
	g.attempted = g.now()
	if err != nil {
		return refreshFailed
	}
	g.keys, g.fetched = keys, g.attempted
	return refreshed
}

func (g *githubKeys) fetch(ctx context.Context) (map[string]*ecdsa.PublicKey, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, githubKeysURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	if g.token != "" {
		req.Header.Set("Authorization", "Bearer "+g.token)
	}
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
