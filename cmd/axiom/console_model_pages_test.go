package main

import (
	"net/http"
	"testing"
	"time"
	"uuid"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/accounts"
	"axiom/internal/catalog"
	"axiom/internal/gateway"
	"axiom/internal/observability"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
	"axiom/internal/suppliers"
)

var pagesNow = time.Date(2026, 12, 3, 15, 30, 0, 0, time.UTC)

// day is the UTC day age days before the clock's through (yesterday); -1 is today.
func day(k pageClock, age int) time.Time { return k.through.AddDate(0, 0, -age) }

// TestModelStatsWindows: today stands apart, the week and the 12 weekly spans end yesterday, the month is 30 days, the
// availability counts the week's calls through Axiom, and the change compares the last two weeks.
func TestModelStatsWindows(t *testing.T) {
	t.Parallel()
	k := clockAt(pagesNow)
	var tl tally
	for _, r := range []struct {
		age                         int
		tokens, successes, failures int64
	}{
		{-1, 5, 1, 0}, {0, 100, 9, 1}, {6, 1, 0, 0}, {7, 50, 3, 3}, {29, 10, 0, 0}, {30, 20, 0, 0}, {84, 999, 0, 0},
	} {
		tl.addDay(k, observability.PublicDay{Day: day(k, r.age), Tokens: r.tokens, Successes: r.successes, Failures: r.failures})
	}
	got := statsBody("acme/m", &tl, 2, 202)
	change, rank, part := 101.0/50-1, 2, 101.0/202
	weekly := []int64{0, 0, 0, 0, 0, 0, 0, 30, 0, 0, 50, 101}
	today, week, month := int64(5), int64(101), int64(161)
	want := consoleapi.ModelStats{
		Model: "acme/m", TokensToday: &today, TokensWeek: &week, TokensMonth: &month, WeeklyTokens: &weekly,
		WeekChange: &change, Rank: &rank, Share: &part, Availability: &consoleapi.Availability{Counted: 10, Failed: 1},
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("(-want +got):\n%s", diff)
	}
	if fresh := statsBody("acme/new", &tally{weekly: [12]int64{11: 3}, week: 3}, 1, 3); fresh.WeekChange != nil {
		t.Errorf("a model without last week's tokens has a change %v; the page says it is new", *fresh.WeekChange)
	}
}

// TestIncidents: a line's day is an incident from 5% of at least 10 counted attempts, within the last 30 days, and names
// the line that rescued it most, the first codename on a tie.
func TestIncidents(t *testing.T) {
	t.Parallel()
	k := clockAt(pagesNow)
	d := detail{lineDays: map[dayLine]*availability{}, rescued: map[dayLine]map[string]int64{}}
	for _, c := range []struct {
		age             int
		line            string
		counted, failed int64
	}{
		{0, "ga", 20, 1}, {0, "gb", 21, 1}, {1, "ga", 9, 9}, {2, "ga", 10, 1}, {30, "ga", 100, 100},
	} {
		d.lineDays[dayLine{day(k, c.age), c.line}] = &availability{c.counted, c.failed}
	}
	d.rescued[dayLine{day(k, 0), "ga"}] = map[string]int64{"gc": 2, "gb": 2, "gd": 1}
	gb := "gb"
	want := []consoleapi.Incident{
		{Day: dateOf(day(k, 0)), Line: "ga", Counted: 20, Failed: 1, RescuedBy: &gb},
		{Day: dateOf(day(k, 2)), Line: "ga", Counted: 10, Failed: 1},
	}
	if diff := cmp.Diff(want, d.incidents(k)); diff != "" {
		t.Errorf("(-want +got):\n%s", diff)
	}
}

// TestPlaceNamesPublishedLines: a row is the model its endpoint serves, on its line only where the site publishes the
// model on it; an endpoint of no published model, and a name the catalog cannot resolve, are no row of the pages.
func TestPlaceNamesPublishedLines(t *testing.T) {
	t.Parallel()
	model, other := uuid.NewV7(), uuid.NewV7()
	v := pageView{
		models: []gateway.PublicModel{{ID: "acme/m", Endpoints: []gateway.PublicEndpoint{{Name: "ga"}}}},
		byID:   map[string]int{"acme/m": 0}, lines: map[string]map[string]bool{"acme/m": {"ga": true}},
	}
	v.byCatalog = map[catalog.ModelID]string{catalog.ModelID(model): "acme/m"}
	published, unpublished, foreign := uuid.NewV7(), uuid.NewV7(), uuid.NewV7()
	endpoints := map[uuid.UUID]suppliers.PublicEndpoint{
		published: {Codename: "ga", Model: model}, unpublished: {Codename: "gz", Model: model}, foreign: {Codename: "ga", Model: other},
	}
	type place struct {
		model, line string
		ok          bool
	}
	for _, c := range []struct {
		name string
		key  observability.PublicKey
		want place
	}{
		{"published line", observability.PublicKey{Endpoint: published}, place{"acme/m", "ga", true}},
		{"line not published", observability.PublicKey{Endpoint: unpublished}, place{"acme/m", "", true}},
		{"another model", observability.PublicKey{Endpoint: foreign}, place{}},
		{"unknown endpoint", observability.PublicKey{Endpoint: uuid.NewV7()}, place{}},
		{"a name without a catalog", observability.PublicKey{Model: "acme/m"}, place{}},
	} {
		model, line, ok := v.place(c.key, endpoints)
		if got := (place{model, line, ok}); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
}

// TestSpeedPointReadsSpeedsFromTheTop: the output speed's pN is the speed N% of replies reached, so p90 is the lowest;
// a time's p90 is the highest.
func TestSpeedPointReadsSpeedsFromTheTop(t *testing.T) {
	t.Parallel()
	var h observability.Histogram
	// A tenth of the calls in [80, 100), the rest in [8000, 10000): hundredths of a token a second for the speed, so 0.8
	// to 1 and 80 to 100 a second, and milliseconds for a time.
	h[10], h[30] = 10, 90
	speed := speedPoint(pagesNow, observability.MeasureSpeed, &h)
	ms := speedPoint(pagesNow, observability.MeasureFirstToken, &h)
	if speed.P50 < 80 || speed.P90 >= 1 {
		t.Errorf("speed p50 %v, p90 %v; want p50 among the fast replies and p90 among the slow", speed.P50, speed.P90)
	}
	if ms.P50 < 8000 || ms.P90 < 8000 || ms.P99 < ms.P90 {
		t.Errorf("time p50 %v, p90 %v, p99 %v; want them among the slow calls, rising", ms.P50, ms.P90, ms.P99)
	}
}

// TestSendFeedback: anyone may send feedback; a signed-in sender's account is kept; blank text is refused; the eleventh
// within an hour from one network is refused with the wait.
func TestSendFeedback(t *testing.T) {
	f := newConsoleFixture(t)
	const path = "/feedback"
	expect(t, "blank text", f.do(http.MethodPost, path, `{"kind":"model","text":"  "}`), http.StatusBadRequest, consoleapi.ErrorCodeInvalidRequest)
	expect(t, "unknown kind", f.do(http.MethodPost, path, `{"kind":"price","text":"x"}`), http.StatusBadRequest, consoleapi.ErrorCodeInvalidRequest)
	owner := f.owner()
	expect(t, "signed in", f.do(http.MethodPost, path, `{"kind":"data","text":"wrong","page":"/models/acme/m","model_id":"acme/m"}`, as(owner)),
		http.StatusAccepted, "")
	for range 9 {
		expect(t, "anonymous", f.do(http.MethodPost, path, `{"kind":"language","text":"Deutsch"}`), http.StatusAccepted, "")
	}
	limited := f.do(http.MethodPost, path, `{"kind":"model","text":"one more"}`)
	expect(t, "the eleventh", limited, http.StatusTooManyRequests, consoleapi.ErrorCodeRateLimited)
	if limited.Header().Get("Retry-After") == "" {
		t.Error("the refusal names no wait")
	}
	var page []accounts.Feedback
	if err := f.db.ReadTx(t.Context(), pg.PlatformScope(), func(tx pg.Tx) (err error) {
		page, _, err = accounts.ListFeedback(t.Context(), tx, accounts.FeedbackQuery{Kind: accounts.FeedbackData, PageSize: 5})
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if len(page) != 1 || page[0].Account == (accounts.AccountID{}) || page[0].Page != "/models/acme/m" || page[0].Model != "acme/m" {
		t.Errorf("the signed-in feedback is stored as %+v", page)
	}
}

// TestModelPagesArePublicAndCached: the pages' reads need no session and may be cached for a minute; a model the site
// does not publish is a 404; a site without calls answers empty lists, not zeros.
func TestModelPagesArePublicAndCached(t *testing.T) {
	f := newConsoleFixture(t)
	for _, path := range []string{"/models/stats", "/lines", "/doc-entries"} {
		rec := f.do(http.MethodGet, path, "")
		expect(t, path, rec, http.StatusOK, "")
		if got := rec.Header().Get("Cache-Control"); got != publicCache {
			t.Errorf("%s: Cache-Control %q, want %q", path, got, publicCache)
		}
	}
	var stats consoleapi.ModelStatsList
	decode(t, f.do(http.MethodGet, "/models/stats", ""), &stats)
	if len(stats.Data) != 0 || stats.TotalTokensWeek != nil {
		t.Errorf("a site without calls: %+v", stats)
	}
	for _, path := range []string{"/models/acme/none/stats", "/models/acme/none/speed", "/models/acme/none/price-changes"} {
		expect(t, path, f.do(http.MethodGet, path, ""), http.StatusNotFound, consoleapi.ErrorCodeNotFound)
	}
	expect(t, "spend without a session", f.do(http.MethodGet, "/models/spend", ""), http.StatusUnauthorized, "")
	var spend consoleapi.ModelSpendList
	rec := f.do(http.MethodGet, "/models/spend", "", as(f.owner()))
	expect(t, "spend", rec, http.StatusOK, "")
	decode(t, rec, &spend)
	if len(spend.Data) != 0 || spend.Since.Day() != 1 {
		t.Errorf("an account without calls: %+v", spend)
	}
}
