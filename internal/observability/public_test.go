package observability

import (
	"testing"
	"time"
	"uuid"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"

	"axiom/internal/catalog"
	"axiom/internal/platform"
	"axiom/internal/platform/pg"
)

// publicCalls are the calls of TestPublicRollups on site at at: each row of the table below is one call, its attempts
// on lines a and b. It returns the calls and the two endpoints.
func publicCalls(site uuid.UUID, at time.Time) (calls []CallRecord, a, b uuid.UUID) {
	a, b = uuid.NewV7(), uuid.NewV7()
	type attempt struct {
		endpoint *uuid.UUID
		outcome  AttemptOutcome
		kind     string
	}
	for i, c := range []struct {
		kind       string
		attempts   []attempt
		output     int64
		firstToken time.Duration
		latency    time.Duration
		pending    bool
		model      string
	}{
		// A streamed reply on a: 900 tokens in 0.9 s after a first token at 300 ms, 1000 tokens a second.
		{"", []attempt{{&a, AttemptCommitted, ""}}, 900, 300 * time.Millisecond, 1200 * time.Millisecond, false, "m"},
		// Failed on a, rescued by b; a rate limit before it says nothing of a line.
		{
			"",
			[]attempt{{&b, AttemptFailed, "rate_limited"}, {&a, AttemptFailed, "upstream_error"}, {&b, AttemptCommitted, ""}},
			10, 200 * time.Millisecond, 400 * time.Millisecond, false, "m",
		},
		// Timed out on a: a counted failure of the call and of the line.
		{"timeout", []attempt{{&a, AttemptFailed, "timeout"}}, 0, 0, 5 * time.Second, false, "m"},
		// Refused before any line: kept under the name the client wrote, not a failure of the model.
		{"invalid_request", nil, 0, 0, 10 * time.Millisecond, false, "Some-Name"},
		// An image on b, which streamed nothing: a generation; its usage is pending, so no tokens.
		{"", []attempt{{&b, AttemptCommitted, ""}}, 0, 0, 3 * time.Second, true, "m"},
	} {
		r := record(uuid.NewV7(), at.Add(time.Duration(i)*time.Second))
		r.Site, r.ErrorKind, r.Model, r.FirstToken, r.Latency = site, c.kind, c.model, c.firstToken, c.latency
		r.Usage = map[catalog.Item]int64{catalog.ItemInput: 100, catalog.ItemCacheRead: 50, catalog.ItemOutput: c.output}
		physical := int64(150)
		r.PhysicalInput = &physical
		r.Attempts = nil
		for seq, at := range c.attempts {
			r.Attempts = append(r.Attempts, AttemptRecord{
				Seq: platform.AttemptSeq(seq + 1), Endpoint: *at.endpoint, Supplier: uuid.NewV7(), Outcome: at.outcome, ErrorKind: at.kind,
				StartedAt: r.At, FinishedAt: r.At.Add(c.latency),
			})
		}
		if c.pending {
			r = pendingOf(r)
		}
		calls = append(calls, r)
	}
	return calls, a, b
}

// publicRows are everything the public rollups hold of a site around one moment.
type publicRows struct {
	days    []PublicDay
	speeds  []PublicSpeed
	tokens  []PublicTokens
	rescues []PublicRescue
}

func readPublic(t *testing.T, db *pg.DB, site uuid.UUID, at time.Time) (r publicRows) {
	t.Helper()
	day := at.Truncate(24 * time.Hour)
	if err := db.ReadTx(t.Context(), platformScope, func(tx pg.Tx) (err error) {
		if r.days, err = ReadPublicDays(t.Context(), tx, site, day, day.AddDate(0, 0, 1), nil); err != nil {
			return err
		}
		if r.speeds, err = ReadPublicSpeeds(t.Context(), tx, site, at.Truncate(time.Hour), at.Add(time.Hour), nil, false); err != nil {
			return err
		}
		if r.tokens, err = ReadPublicTokens(t.Context(), tx, site, at.Add(-time.Hour), nil); err != nil {
			return err
		}
		r.rescues, err = ReadPublicRescues(t.Context(), tx, site, day, nil)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return r
}

// byKey is the days by key, each without its day and key, which must all be day.
func byKey(t *testing.T, days []PublicDay, day time.Time) map[PublicKey]PublicDay {
	t.Helper()
	got := map[PublicKey]PublicDay{}
	for _, d := range days {
		if !d.Day.Equal(day) {
			t.Errorf("day %s, want %s", d.Day, day)
		}
		key := d.PublicKey
		d.Day, d.PublicKey = time.Time{}, PublicKey{}
		got[key] = d
	}
	return got
}

// measured is how many calls each measure counted on each endpoint, and the speed histogram summed.
func measured(speeds []PublicSpeed) (map[Measure]map[uuid.UUID]int64, Histogram) {
	out := map[Measure]map[uuid.UUID]int64{}
	var speed Histogram
	for _, s := range speeds {
		if out[s.Measure] == nil {
			out[s.Measure] = map[uuid.UUID]int64{}
		}
		out[s.Measure][s.Endpoint] += s.Calls
		if s.Measure == MeasureSpeed {
			speed[s.Bin] += s.Calls
		}
	}
	return out, speed
}

// TestPublicRollups: every call counts once by the line that answered it, every counted attempt once by its own line, a
// call no line answered by its name; tokens leave out a pending call; a reply is timed only when it streamed enough;
// a rescue names both lines.
func TestPublicRollups(t *testing.T) {
	t.Parallel()
	db := openDB(t)
	site := uuid.NewV7()
	at := time.Now().Add(-10 * time.Minute).UTC().Truncate(time.Second)
	calls, a, b := publicCalls(site, at)
	for _, c := range calls {
		if c.BillingPending {
			keepPending(t, db, c)
		} else {
			keep(t, db, c)
		}
	}
	for usageBatch(t, db, 2) {
	}
	day := at.Truncate(24 * time.Hour)
	r := readPublic(t, db, site, at)
	wantDays := map[PublicKey]PublicDay{
		{Endpoint: a}: {
			Requests: 2, Successes: 1, Failures: 1, Tokens: 150 + 900 + 150, Input: 200, CacheRead: 100,
			Output: 900, CacheRateRead: 100, CacheRateInput: 300, Attempts: 3, AttemptFailures: 2,
		},
		{Endpoint: b}: {
			Requests: 2, Successes: 2, Tokens: 160, Input: 100, CacheRead: 50, Output: 10, CacheRateRead: 50,
			CacheRateInput: 150, Attempts: 2,
		},
		{Model: "Some-Name"}: {Requests: 1, Tokens: 150, Input: 100, CacheRead: 50, CacheRateRead: 50, CacheRateInput: 150},
	}
	if diff := cmp.Diff(wantDays, byKey(t, r.days, day)); diff != "" {
		t.Errorf("days (-want +got):\n%s", diff)
	}
	counts, speed := measured(r.speeds)
	wantCounts := map[Measure]map[uuid.UUID]int64{
		MeasureFirstToken: {a: 1, b: 1}, MeasureSpeed: {a: 1}, MeasureReply: {a: 1}, MeasureGeneration: {b: 1},
	}
	if diff := cmp.Diff(wantCounts, counts); diff != "" {
		t.Errorf("speed histograms (-want +got):\n%s", diff)
	}
	if v, ok := SpeedPercentile(&speed, 50); !ok || v < 750 || v > 1250 {
		t.Errorf("the timed reply's speed reads %v tokens a second, want about 1000", v)
	}
	byEndpoint := cmpopts.SortSlices(func(x, y PublicTokens) bool { return x.Endpoint.String() < y.Endpoint.String() })
	if diff := cmp.Diff([]PublicTokens{{a, 1200}, {b, 160}}, r.tokens, byEndpoint); diff != "" {
		t.Errorf("tokens (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]PublicRescue{{Day: day, Failed: a, Rescue: b, Calls: 1}}, r.rescues); diff != "" {
		t.Errorf("rescues (-want +got):\n%s", diff)
	}
}

// TestPublicFilterPicksOneModel: a filter reads its endpoints' rows, the zero UUID picking the calls no line answered, and
// nothing of another model.
func TestPublicFilterPicksOneModel(t *testing.T) {
	t.Parallel()
	db := openDB(t)
	site := uuid.NewV7()
	at := time.Now().Add(-10 * time.Minute).UTC()
	calls, a, b := publicCalls(site, at)
	keep(t, db, calls[:4]...)
	for usageBatch(t, db, 10) {
	}
	day := time.Date(at.Year(), at.Month(), at.Day(), 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name   string
		filter *PublicFilter
		want   []PublicKey
	}{
		{"every row", nil, []PublicKey{{Endpoint: a}, {Endpoint: b}, {Model: "Some-Name"}}},
		{"one endpoint", &PublicFilter{Endpoints: []uuid.UUID{b}}, []PublicKey{{Endpoint: b}}},
		{"endpoint and the calls no line answered", &PublicFilter{Endpoints: []uuid.UUID{a, uuid.Nil()}}, []PublicKey{{Endpoint: a}, {Model: "Some-Name"}}},
		{"nothing", &PublicFilter{}, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var days []PublicDay
			if err := db.ReadTx(t.Context(), platformScope, func(tx pg.Tx) (err error) {
				days, err = ReadPublicDays(t.Context(), tx, site, day, day.AddDate(0, 0, 1), tc.filter)
				return err
			}); err != nil {
				t.Fatal(err)
			}
			var got []PublicKey
			for _, d := range days {
				got = append(got, d.PublicKey)
			}
			if diff := cmp.Diff(tc.want, got, cmpopts.SortSlices(func(x, y PublicKey) bool { return x.Endpoint.String()+x.Model < y.Endpoint.String()+y.Model })); diff != "" {
				t.Errorf("(-want +got):\n%s", diff)
			}
		})
	}
}

// TestPublicDaysLeaveOutTheClientAndAddUp: a call the client left counts neither as a success nor as a failure, so an
// upstream timeout beside it is 0% available, not 50%, and it is no rescue; a day's token parts, cache writes included,
// add up to its tokens, also when the reported caches overlap the prompt.
func TestPublicDaysLeaveOutTheClientAndAddUp(t *testing.T) {
	t.Parallel()
	db := openDB(t)
	site, a, b := uuid.NewV7(), uuid.NewV7(), uuid.NewV7()
	at := time.Now().Add(-10 * time.Minute).UTC().Truncate(time.Second)
	keep(t, db, leftCalls(site, a, b, at)...)
	for usageBatch(t, db, 10) {
	}
	r := readPublic(t, db, site, at)
	got := byKey(t, r.days, at.Truncate(24*time.Hour))
	if d := got[PublicKey{Endpoint: a}]; d.Requests != 2 || d.Successes != 0 || d.Failures != 1 || d.Attempts != 1 || d.AttemptFailures != 1 {
		t.Errorf("line a %+v: want 2 calls, no success, 1 failure, 1 counted attempt that failed", d)
	}
	d := got[PublicKey{Endpoint: b}]
	if d.Tokens != 210 || d.Input+d.CacheRead+d.CacheWrite+d.Output != d.Tokens || d.CacheWrite != 30+20 || d.CacheRead != 20+80 {
		t.Errorf("line b %+v: want 210 tokens in parts that add up to them, 50 written and 100 read from cache", d)
	}
	if len(r.rescues) != 0 {
		t.Errorf("rescues %+v: a call the client left rescued nothing", r.rescues)
	}
}

// leftCalls are TestPublicDaysLeaveOutTheClientAndAddUp's calls of site at at, on lines a and b.
func leftCalls(site, a, b uuid.UUID, at time.Time) []CallRecord {
	type attempt struct {
		endpoint uuid.UUID
		outcome  AttemptOutcome
		kind     string
	}
	var calls []CallRecord
	for i, c := range []struct {
		kind     string
		attempts []attempt
		usage    map[catalog.Item]int64
		physical int64
	}{
		{"timeout", []attempt{{a, AttemptFailed, "timeout"}}, nil, -1},
		// Failed on b, then the client left while a answered: not a rescue, and no success of a.
		{"", []attempt{{b, AttemptFailed, "upstream_error"}, {a, AttemptCommitted, "cancelled"}}, nil, -1},
		{"", []attempt{{b, AttemptCommitted, ""}}, map[catalog.Item]int64{
			catalog.ItemInput: 50, catalog.ItemCacheRead: 20, catalog.ItemCacheWrite: 30, catalog.ItemOutput: 10,
		}, 100},
		// The reported caches overlap: 80 read and 80 written of a 100-token prompt.
		{"", []attempt{{b, AttemptCommitted, ""}}, map[catalog.Item]int64{catalog.ItemCacheRead: 80, catalog.ItemCacheWrite: 80}, 100},
	} {
		r := record(uuid.NewV7(), at.Add(time.Duration(i)*time.Second))
		r.Site, r.ErrorKind, r.Usage, r.FirstToken, r.Attempts = site, c.kind, c.usage, 0, nil
		if c.physical >= 0 {
			r.PhysicalInput = &c.physical
		}
		for seq, e := range c.attempts {
			r.Attempts = append(r.Attempts, AttemptRecord{
				Seq: platform.AttemptSeq(seq + 1), Endpoint: e.endpoint, Supplier: uuid.NewV7(), Outcome: e.outcome, ErrorKind: e.kind,
				StartedAt: r.At, FinishedAt: r.At.Add(time.Second),
			})
		}
		calls = append(calls, r)
	}
	return calls
}

// TestAccountSpendListsFreeModels: a model the account called successfully this month is listed even at no spend, and
// one it was charged for only on failed calls is listed at that spend; one it only failed on free of charge is not.
func TestAccountSpendListsFreeModels(t *testing.T) {
	t.Parallel()
	db := openDB(t)
	account := uuid.NewV7()
	at := time.Now().Add(-10 * time.Minute).UTC()
	free, failed, charged := record(account, at), record(account, at), record(account, at)
	free.Model, free.ErrorKind, free.PriceNano, free.Free = "acme/free", "", 0, true
	failed.Model, failed.ErrorKind, failed.PriceNano, failed.Free = "acme/failed", "timeout", 0, true
	charged.Model, charged.ErrorKind, charged.PriceNano, charged.Free = "acme/charged", "timeout", 700, false
	keep(t, db, free, failed, charged)
	for usageBatch(t, db, 10) {
	}
	var got []ModelSpend
	if err := db.ReadTx(t.Context(), accountScope(account), func(tx pg.Tx) (err error) {
		got, err = ReadAccountSpend(t.Context(), tx, account, at.Add(-time.Hour))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	want := []ModelSpend{{Model: "acme/charged", Currency: "USD", Nano: "700"}, {Model: "acme/free", Currency: "USD", Nano: "0"}}
	if diff := cmp.Diff(want, got, cmpopts.SortSlices(func(a, b ModelSpend) bool { return a.Model < b.Model })); diff != "" {
		t.Errorf("(-want +got):\n%s", diff)
	}
}
