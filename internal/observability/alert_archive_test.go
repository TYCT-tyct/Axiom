package observability

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"axiom/internal/platform/alert"
	"axiom/internal/platform/pg"
)

const archiveSegment = 16 << 20

// segmentEnd is the byte position at the end of segment seg of log 0.
func segmentEnd(seg int64) int64 { return (seg + 1) * archiveSegment }

func walName(seg int) string { return fmt.Sprintf("0000000100000000%08X", seg) }

// TestArchiveLagDecision: failures rising with no success, or an archived segment that stays put for two archive
// timeouts while WAL lies beyond it, is behind. An idle server, a disabled archive, the first observation, reset
// statistics, a recovered failure and the first write after a long idle are not.
func TestArchiveLagDecision(t *testing.T) {
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	ago := func(d time.Duration) *time.Time { v := now.Add(-d); return &v }
	base := archiverState{
		Mode: "on", Timeout: 5 * time.Minute, Now: now, SegmentSize: archiveSegment,
		LastArchivedWAL: walName(3), CurrentLSN: segmentEnd(3) + 100, ArchivedCount: 10, FailedCount: 2,
	}
	seen := archivePosition{Seen: true, ArchivedCount: 10, FailedCount: 2, Wal: walName(3), Since: ago(time.Minute)}
	with := func(f func(*archivePosition)) archivePosition { p := seen; f(&p); return p }
	history := func(s *archiverState) { s.LastArchivedWAL = "00000002.history" }
	tests := []struct {
		name   string
		change func(*archiverState)
		before archivePosition
		reason string // empty: no alert
		since  *time.Time
	}{
		{name: "first observation gives no verdict", change: func(s *archiverState) { s.FailedCount = 50 }},
		{name: "disabled", change: func(s *archiverState) { s.Mode = "off"; s.FailedCount = 50 }, before: seen},
		{name: "standby", change: func(s *archiverState) { s.InRecovery = true; s.FailedCount = 50 }, before: seen},
		{name: "failures rose with no success", change: func(s *archiverState) { s.FailedCount = 3 }, before: seen, reason: "failing", since: ago(time.Minute)},
		{
			name: "still failing when this minute had no new attempt", before: with(func(p *archivePosition) { p.Failing = true }),
			reason: "failing", since: ago(time.Minute),
		},
		{
			name: "a success clears the failure", change: func(s *archiverState) { s.ArchivedCount = 11 },
			before: with(func(p *archivePosition) { p.Failing = true }), since: ago(time.Minute),
		},
		{
			name: "failing after the last success was a history file", change: func(s *archiverState) { history(s); s.FailedCount = 3 },
			before: seen, reason: "failing", since: ago(time.Minute),
		},
		{
			name:   "reset with WAL past the old segment and an old timer gives no verdict",
			change: func(s *archiverState) { s.ArchivedCount, s.FailedCount, s.LastArchivedWAL = 0, 0, "" },
			before: with(func(p *archivePosition) { p.Failing, p.Since = true, ago(time.Hour) }),
		},
		{
			name: "stalled: same segment past two timeouts", before: with(func(p *archivePosition) { p.Since = ago(11 * time.Minute) }),
			reason: "stalled", since: ago(11 * time.Minute),
		},
		{
			name: "stalled although the newest archived file is a history file", change: history,
			before: with(func(p *archivePosition) { p.Since = ago(11 * time.Minute) }), reason: "stalled", since: ago(11 * time.Minute),
		},
		{name: "a history file with nothing seen is unknown", change: history, before: archivePosition{Seen: true, ArchivedCount: 10, FailedCount: 2}},
		{name: "quiet for under two timeouts", before: with(func(p *archivePosition) { p.Since = ago(9 * time.Minute) }), since: ago(9 * time.Minute)},
		{
			name:   "a newer segment was archived: the clock starts again",
			before: with(func(p *archivePosition) { p.Wal, p.Since = walName(2), ago(time.Hour) }), since: ago(0),
		},
		{
			name: "first write after a long idle", change: func(s *archiverState) { s.LastArchived = ago(6 * time.Hour) },
			before: with(func(p *archivePosition) { p.Wal, p.Since = "", nil }), since: ago(0),
		},
		{
			name: "idle: nothing past the archived segment", change: func(s *archiverState) { s.CurrentLSN = segmentEnd(3) },
			before: with(func(p *archivePosition) { p.Since = ago(time.Hour) }),
		},
		{
			name: "no archive_timeout never stalls by time", change: func(s *archiverState) { s.Timeout = 0 },
			before: with(func(p *archivePosition) { p.Since = ago(time.Hour) }), since: ago(time.Hour),
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s, p := base, tt.before
			if tt.change != nil {
				tt.change(&s)
			}
			fields, behind := s.archiveLag(&p)
			if behind != (tt.reason != "") || behind && fields["reason"] != tt.reason {
				t.Fatalf("behind=%v fields=%v, want reason %q", behind, fields, tt.reason)
			}
			if (p.Since == nil) != (tt.since == nil) || p.Since != nil && !p.Since.Equal(*tt.since) {
				t.Fatalf("first seen %v, want %v", p.Since, tt.since)
			}
		})
	}
}

// TestAlertRuleLimit: the seeded default rules fill up to the limit with administrator rules and save, and one more is
// refused. The limit leaves room for the defaults migrations add to a configuration that already holds many rules.
func TestAlertRuleLimit(t *testing.T) {
	db := openSpendDB(t)
	var c AlertConfiguration
	alertTx(t, db, func(tx pg.Tx) (err error) { c, err = GetAlertConfiguration(t.Context(), tx); return err })
	for i := 0; len(c.Rules) <= maxAlertRules; i++ {
		r := c.Rules[0]
		r.ID = fmt.Sprintf("extra-%d", i)
		c.Rules = append(c.Rules, r)
	}
	over := c
	over.Rules = c.Rules[:maxAlertRules+1]
	alertTx(t, db, func(tx pg.Tx) error {
		if err := SetAlertConfiguration(t.Context(), tx, over); !errors.Is(err, ErrAlertConfiguration) {
			t.Fatalf("%d rules: %v, want refused", len(over.Rules), err)
		}
		return nil
	})
	c.Rules = c.Rules[:maxAlertRules]
	alertTx(t, db, func(tx pg.Tx) error {
		if err := SetAlertConfiguration(t.Context(), tx, c); err != nil {
			t.Fatalf("%d rules did not save: %v", len(c.Rules), err)
		}
		return nil
	})
}

// TestArchiveLagRaisesAndResolvesOnce: behind raises a critical signal each run; recovery resolves once and a healthy
// server then writes nothing. The migrated configuration carries the default rule, and the test server does not
// archive, so the real read must report archiving off.
func TestArchiveLagRaisesAndResolvesOnce(t *testing.T) {
	db := openSpendDB(t)
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	behind := archiverState{Mode: "on", Now: now, ArchivedCount: 1, FailedCount: 3}
	healthy := archiverState{Mode: "on", Now: now, ArchivedCount: 1}
	signals := func() (n int) {
		if err := db.ReadTx(t.Context(), platformScope, func(tx pg.Tx) error {
			return tx.QueryRow(t.Context(), `SELECT count(*) FROM platform.alert_signals WHERE body->>'kind'=$1`, archiveLagKind).Scan(&n)
		}); err != nil {
			t.Fatal(err)
		}
		return n
	}
	apply := func(s archiverState) {
		alertTx(t, db, func(tx pg.Tx) error { return applyArchiveLag(t.Context(), tx, s) })
	}
	consume := func() {
		alertTx(t, db, func(tx pg.Tx) error {
			return alert.Consume(t.Context(), tx, func(s alert.Signal) error { return applyAlert(t.Context(), tx, s, now) })
		})
	}

	alertTx(t, db, func(tx pg.Tx) error { return checkArchiveLagRule(t, tx) })

	apply(healthy)
	if n := signals(); n != 0 {
		t.Fatalf("healthy server wrote %d signals", n)
	}
	apply(behind)
	apply(behind)
	if n := signals(); n != 2 {
		t.Fatalf("behind wrote %d signals, want one per run", n)
	}
	apply(healthy) // resolves while the raises are still unconsumed
	consume()
	var open int
	alertTx(t, db, func(tx pg.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*) FROM observability.alert_events WHERE kind=$1 AND resolved_at IS NULL`, archiveLagKind).Scan(&open)
	})
	if open != 0 {
		t.Fatalf("%d archive_lag events still open after recovery", open)
	}
	apply(healthy)
	apply(healthy)
	if n := signals(); n != 0 {
		t.Fatalf("resolved server keeps writing signals: %d", n)
	}

	var s archiverState
	alertTx(t, db, func(tx pg.Tx) (err error) { s, err = readArchiverState(t.Context(), tx); return err })
	if s.Mode != "off" || s.SegmentSize != archiveSegment {
		t.Fatalf("read state %+v", s)
	}
	if _, behind := s.archiveLag(&archivePosition{}); behind {
		t.Fatal("a server with archiving off alerted")
	}
}

// checkArchiveLagRule asserts the migrated configuration holds exactly the default rule, unbound to any channel.
func checkArchiveLagRule(t *testing.T, tx pg.Tx) error {
	t.Helper()
	c, err := GetAlertConfiguration(t.Context(), tx)
	if err != nil {
		return err
	}
	n := 0
	for _, r := range c.Rules {
		if r.Kind == archiveLagKind && r.ID == "archive-lag" && r.Channel == "" && r.Threshold == 1 && r.MinimumSeverity == "warning" {
			n++
		}
	}
	if n != 1 {
		t.Fatalf("migrated configuration has %d default archive_lag rules: %+v", n, c.Rules)
	}
	return nil
}
