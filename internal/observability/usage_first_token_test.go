package observability

import (
	"testing"
	"time"
	"uuid"
)

func TestUsageFirstTokenMedianIsOverTheWindow(t *testing.T) {
	t.Parallel()
	db := openDB(t)
	at := time.Date(2026, 11, 2, 0, 0, 0, 0, time.UTC)
	account := uuid.NewV7()
	shape := record(account, at)
	call := func(hour int, firstToken time.Duration) CallRecord {
		r := record(account, at.Add(time.Duration(hour)*time.Hour))
		r.Site, r.Key, r.Workspace, r.Model, r.FirstToken = shape.Site, shape.Key, shape.Workspace, shape.Model, firstToken
		return r
	}
	// The key's three quick calls in one hour and its slow call in the next have the mean of the hours' medians at
	// 2.5 s, and the key's median at a quick call; with another key's three calls of 9 s the window's median is the slow call.
	noOutput := record(account, at.Add(time.Hour))
	noOutput.FirstToken = 0
	var others []CallRecord
	for range 3 {
		other := record(account, at.Add(time.Hour))
		other.FirstToken = 9 * time.Second
		others = append(others, other)
	}
	foreign := record(uuid.NewV7(), at)
	foreign.FirstToken = 7 * time.Second
	keep(t, db, call(0, 100*time.Millisecond), call(0, 100*time.Millisecond), call(0, 100*time.Millisecond),
		call(1, 5*time.Second), noOutput, foreign)
	keep(t, db, others...)
	usageBatch(t, db, 1000)
	q := UsageQuery{Account: account, Since: at, Until: at.Add(2 * time.Hour), Granularity: "hour", FirstToken: true}
	for _, tc := range []struct {
		name   string
		query  func(UsageQuery) UsageQuery
		lo, hi int64 // the median lies in [lo, hi), a latency bin; hi 0 is none
	}{
		{"window", func(q UsageQuery) UsageQuery { return q }, 5000, 6000},
		{"one key", func(q UsageQuery) UsageQuery { q.Key = &shape.Key; return q }, 100, 120},
		{"one hour and key", func(q UsageQuery) UsageQuery { q.Since, q.Key = at.Add(time.Hour), &shape.Key; return q }, 5000, 6000},
		{"not asked", func(q UsageQuery) UsageQuery { q.FirstToken = false; return q }, 0, 0},
		{"no output", func(q UsageQuery) UsageQuery { q.Key = &noOutput.Key; return q }, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			checkMedian(t, usageRead(t, db, accountScope(account), tc.query(q)).FirstTokenMedian, tc.lo, tc.hi)
		})
	}
}

// checkMedian wants a median in [lo, hi), or none when hi is 0.
func checkMedian(t *testing.T, got *int64, lo, hi int64) {
	t.Helper()
	switch {
	case hi == 0 && got != nil:
		t.Fatalf("median %d, want none", *got)
	case hi == 0:
	case got == nil:
		t.Fatalf("no median, want [%d,%d)", lo, hi)
	case *got < lo || *got >= hi:
		t.Fatalf("median %d, want [%d,%d)", *got, lo, hi)
	}
}
