package accounts_test

import (
	"context"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"axiom/internal/accounts"
	"axiom/internal/platform/jsonx"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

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
		// The list was fetched a moment ago, so a key it lacks may only be new: GitHub is told to try again.
		{"key GitHub does not list yet", "unlisted", x.github.sign(t, "unlisted", body), body, http.StatusServiceUnavailable},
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
	x.clock.Advance(time.Minute + time.Second)
	if w := x.post(t, body, "unlisted", x.github.sign(t, "unlisted", body)); w.Code != http.StatusUnauthorized {
		t.Errorf("a key a fresh list does not hold: status %d, want 401", w.Code)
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

// checkLeakNotice: the one notice a report made, and the one audit entry of the key its two reports named.
func (x *scanning) checkLeakNotice(t *testing.T) {
	t.Helper()
	if got := texts(t, x.db, platform, `SELECT kind||'|'||account_id||'|'||user_id||'|'||replace(detail,E'\n','/') FROM accounts.user_notices`); len(got) != 1 ||
		got[0] != "key_leaked|"+a1.String()+"|"+u1.String()+"|Test/"+x.key[len(x.key)-4:]+"/https://github.com/octocat/hello" {
		t.Fatalf("notices: %q", got)
	}
	audit := texts(t, x.db, platform, `SELECT action||'|'||actor_kind||'|'||detail::text FROM platform.audit_log WHERE action='api_key.leak_reported'`)
	if len(audit) != 1 || !strings.Contains(audit[0], `"live": true`) || strings.Contains(audit[0], leakURL) {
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
// user who turned the email switch off still has the notice written, for the inbox; the switch is read at dispatch.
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
		{"email switch off", "status='active'", true, "1"},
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

// TestSecretScanningKeyCache: GitHub's keys are fetched once and kept; an identifier that is not among them makes at
// most one fetch a minute, so an unauthenticated sender cannot make this node ask GitHub for each request. Inside the
// minute a key the list lacks is "try again" (503), since GitHub may have published it since; only a list fetched for
// the request itself makes it unknown (401).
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
	for range 3 {
		if w := x.post(t, body, "rotated", "AAAA"); w.Code != http.StatusServiceUnavailable {
			t.Fatalf("unknown identifier inside the minute: status %d", w.Code)
		}
	}
	x.clock.Advance(time.Minute + time.Second)
	if w := x.post(t, body, "rotated", "AAAA"); w.Code != http.StatusUnauthorized {
		t.Fatalf("an identifier a fresh list lacks: status %d", w.Code)
	}
	if got := x.github.fetched(); got != 2 {
		t.Fatalf("%d fetches, want one more for the unknown identifier", got)
	}
	// GitHub rotates: the new key is told to come back inside the minute, and believed after it.
	x.github.add(t, "rotated", true)
	if w := x.post(t, body, "rotated", x.github.sign(t, "rotated", body)); w.Code != http.StatusServiceUnavailable {
		t.Fatalf("a rotated key inside the minute: %d", w.Code)
	}
	x.clock.Advance(time.Minute + time.Second)
	if w := x.post(t, body, "rotated", x.github.sign(t, "rotated", body)); w.Code != http.StatusOK {
		t.Fatalf("a rotated key was not believed after the node looked again: %d", w.Code)
	}
}

// TestSecretScanningAbandonedRequestDoesNotBlockRefresh: a request that goes away while the node fetches GitHub's keys
// does not fail the fetch or hold the cooldown against the next, valid request.
func TestSecretScanningAbandonedRequestDoesNotBlockRefresh(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	body := report(x.key, leakURL)
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	x.postIn(gone, t, body, "current", x.github.sign(t, "current", body))
	if w := x.signed(t, body); w.Code != http.StatusOK {
		t.Fatalf("a valid report after an abandoned one: status %d", w.Code)
	}
	if got := x.github.fetched(); got != 1 {
		t.Fatalf("%d fetches for the two requests, want the one both share", got)
	}
}

// TestSecretScanningRefreshDoesNotBlockKnownKeys: while a fetch is in flight, a report signed by a key the node already
// holds is answered without waiting for it.
func TestSecretScanningRefreshDoesNotBlockKnownKeys(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	body := report(x.key, leakURL)
	if w := x.signed(t, body); w.Code != http.StatusOK {
		t.Fatalf("status %d", w.Code)
	}
	entered, release := x.github.holdFetches()
	defer release()
	x.clock.Advance(time.Minute + time.Second)
	stranger := make(chan int, 1)
	go func() { stranger <- x.post(t, body, "rotated", "AAAA").Code }()
	<-entered // the fetch is under way and waiting
	known := make(chan int, 1)
	go func() { known <- x.signed(t, body).Code }()
	select {
	case code := <-known:
		if code != http.StatusOK {
			t.Errorf("known key during a fetch: status %d", code)
		}
	case <-time.After(10 * time.Second): // a failure guard only: a pass does not wait for it
		t.Error("a report signed by a known key waited for the fetch")
	}
	release()
	if code := <-stranger; code != http.StatusUnauthorized {
		t.Errorf("the stranger's request ended with %d", code)
	}
}

// TestSecretScanningStaleKeysExpire: with GitHub unreachable, a key known for more than an hour is still believed for a
// day more, and then refused with 503 so GitHub sends the report again later; a node that can reach GitHub again
// refreshes and believes it.
func TestSecretScanningStaleKeysExpire(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	body := report(x.key, leakURL)
	if w := x.signed(t, body); w.Code != http.StatusOK {
		t.Fatalf("status %d", w.Code)
	}
	x.github.server.Close()
	for _, c := range []struct {
		advance time.Duration
		want    int
	}{{2 * time.Hour, http.StatusOK}, {22 * time.Hour, http.StatusOK}, {2 * time.Hour, http.StatusServiceUnavailable}} {
		x.clock.Advance(c.advance)
		if w := x.signed(t, body); w.Code != c.want {
			t.Errorf("%s after the last good fetch: status %d, want %d", c.advance, w.Code, c.want)
		}
	}
}

// TestSecretScanningFetchesWithTheConfiguredToken: the keys are fetched anonymously unless a GitHub token is configured.
func TestSecretScanningFetchesWithTheConfiguredToken(t *testing.T) {
	t.Parallel()
	for _, token := range []string{"", "ghp_example"} {
		x := newScanningWithToken(t, token)
		x.signed(t, report(x.key, leakURL))
		want := ""
		if token != "" {
			want = "Bearer " + token
		}
		x.github.mu.Lock()
		got := x.github.auth
		x.github.mu.Unlock()
		if got != want {
			t.Errorf("token %q: Authorization %q, want %q", token, got, want)
		}
	}
}

// TestSecretScanningKeepsOnlyWhereToLook: the address GitHub reports can hold the key itself, in the path or the query,
// spelled plainly or percent-encoded once or twice, so the notice that stores and mails it keeps no part of it: for
// github.com the owner and repository, for another host the host, and for anything else nothing.
func TestSecretScanningKeepsOnlyWhereToLook(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	body := x.key[len("sk-ax-v1-"):]
	once := strings.ReplaceAll(url.QueryEscape(x.key), "-", "%2D")
	twice := url.QueryEscape(once)
	for _, c := range []struct{ name, where, want string }{
		{"in the path", "github.com/octocat/hello/blob/main/" + x.key + ".env", "https://github.com/octocat/hello"},
		{"in the query", "https://github.com/octocat/hello/search?q=" + x.key + "#" + x.key, "https://github.com/octocat/hello"},
		{"in the owner", "github.com/" + x.key + "/hello", "https://github.com"},
		{"encoded once", "github.com/octocat/hello/blob/" + once, "https://github.com/octocat/hello"},
		{"encoded twice", "github.com/octocat/hello/blob/main/x?k=" + twice, "https://github.com/octocat/hello"},
		{"in the repository", "github.com/octocat/" + x.key, "https://github.com"},
		{"another host", "https://gist.example.org/someone/" + x.key + "?x=" + once, "https://gist.example.org"},
		{"in the host", x.key + ".example.org/a", ""},
		{"not an address", "javascript:" + x.key, ""},
		{"no address", "", ""},
	} {
		if err := pgtest.Run(t.Context(), x.database.Superuser, `DELETE FROM accounts.user_notices WHERE kind='key_leaked'`); err != nil {
			t.Fatal(err)
		}
		if w := x.signed(t, report(x.key, c.where)); w.Code != http.StatusOK {
			t.Fatalf("%s: status %d", c.name, w.Code)
		}
		got := texts(t, x.db, platform, `SELECT split_part(detail,E'\n',3) FROM accounts.user_notices WHERE kind='key_leaked'`)
		if len(got) != 1 || got[0] != c.want {
			t.Errorf("%s: kept %q, want %q", c.name, got, c.want)
		}
		if len(got) == 1 && (strings.Contains(got[0], body[:12]) || regexp.MustCompile(`[0-9A-Za-z]{49}`).MatchString(got[0])) {
			t.Errorf("%s: the notice holds part of the key: %q", c.name, got[0])
		}
	}
}

// TestSecretScanningBoundsAndDedupesReports: a request of more than 1000 reports is refused with 413; a thousand reports
// of one key are one audit entry and one notice, and each still gets its label.
func TestSecretScanningBoundsAndDedupesReports(t *testing.T) {
	t.Parallel()
	x := newScanning(t)
	entry := fmt.Sprintf(`{"token":%q,"type":"axiom_api_key","url":"github.com/o/r","source":"commit"}`, x.key)
	list := func(n int) string { return "[" + strings.TrimSuffix(strings.Repeat(entry+",", n), ",") + "]" }
	if w := x.signed(t, list(1001)); w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("1001 reports: status %d", w.Code)
	}
	w := x.signed(t, list(1000))
	if w.Code != http.StatusOK || strings.Count(w.Body.String(), `"true_positive"`) != 1000 {
		t.Fatalf("1000 reports: status %d", w.Code)
	}
	for _, q := range []string{`SELECT count(*)::text FROM platform.audit_log WHERE action='api_key.leak_reported'`, `SELECT count(*)::text FROM accounts.user_notices WHERE kind='key_leaked'`} {
		if got := texts(t, x.db, platform, q)[0]; got != "1" {
			t.Errorf("%s: %s rows, want 1", q, got)
		}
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
