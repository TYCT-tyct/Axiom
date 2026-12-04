package accounts

import (
	"net/netip"
	"testing"
	"time"
)

// TestFeedbackLimitIsTenPerClockHour: one network sends at most 10 pieces of feedback in a clock hour, however they are
// spread over it; the eleventh waits for the next hour, and is told exactly how long that is.
func TestFeedbackLimitIsTenPerClockHour(t *testing.T) {
	t.Parallel()
	start := time.Date(2026, 12, 4, 9, 0, 0, 0, time.UTC)
	now := start
	s := &Service{guards: newGuards(1, time.Second), now: func() time.Time { return now }}
	ip, other := netip.MustParseAddr("192.0.2.1"), netip.MustParseAddr("198.51.100.1")
	for i := range feedbackPerHour {
		now = start.Add(time.Duration(i) * time.Minute)
		if wait := s.feedbackWait(t.Context(), SiteID{}, ip); wait != 0 {
			t.Fatalf("feedback %d at %v: wait %v, want none", i+1, now, wait)
		}
	}
	for _, c := range []struct {
		at   time.Duration
		ip   netip.Addr
		want time.Duration
	}{
		{30 * time.Minute, ip, 30 * time.Minute},
		{59 * time.Minute, ip, time.Minute},
		{30 * time.Minute, other, 0},
		{time.Hour, ip, 0},
	} {
		now = start.Add(c.at)
		if got := s.feedbackWait(t.Context(), SiteID{}, c.ip); got != c.want {
			t.Errorf("%v from %v at %v: wait %v, want %v", feedbackPerHour+1, c.ip, now, got, c.want)
		}
	}
}
