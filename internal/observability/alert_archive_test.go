package observability

import (
	"testing"
	"time"

	"axiom/internal/platform/alert"
	"axiom/internal/platform/pg"
)

const archiveSegment = 16 << 20

// segmentEnd is the byte position at the end of segment seg of log 0.
func segmentEnd(seg int64) int64 { return (seg + 1) * archiveSegment }

// TestArchiveLagDecision: failure after success, or WAL beyond the newest archived segment with no new segment for
// two archive timeouts, is behind; an idle server, a disabled archive and a recovered failure are not.
func TestArchiveLagDecision(t *testing.T) {
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	ago := func(d time.Duration) *time.Time { v := now.Add(-d); return &v }
	base := archiverState{
		Mode: "on", Timeout: 5 * time.Minute, Now: now, Started: now.Add(-24 * time.Hour),
		LastArchived: ago(time.Minute), LastArchivedWAL: "000000010000000000000003", SegmentSize: archiveSegment, CurrentLSN: segmentEnd(3) + 100,
	}
	tests := []struct {
		name   string
		change func(*archiverState)
		reason string // empty: no alert
	}{
		{"healthy", func(*archiverState) {}, ""},
		{"disabled", func(s *archiverState) { s.Mode = "off"; s.LastFailed = ago(time.Second) }, ""},
		{"standby", func(s *archiverState) { s.InRecovery = true; s.LastFailed = ago(time.Second) }, ""},
		{"failed after last success", func(s *archiverState) { s.LastFailed = ago(30 * time.Second) }, "failing"},
		{"failure older than the success", func(s *archiverState) { s.LastFailed = ago(2 * time.Minute) }, ""},
		{"never archived, failing", func(s *archiverState) { s.LastArchived = nil; s.LastFailed = ago(time.Minute) }, "failing"},
		{"stalled with WAL written", func(s *archiverState) { s.LastArchived = ago(11 * time.Minute) }, "stalled"},
		{"quiet for under two timeouts", func(s *archiverState) { s.LastArchived = ago(9 * time.Minute) }, ""},
		{"idle: nothing written since the archived segment", func(s *archiverState) { s.LastArchived = ago(time.Hour); s.CurrentLSN = segmentEnd(3) }, ""},
		{"never archived, WAL written since start", func(s *archiverState) {
			s.LastArchived, s.LastArchivedWAL = nil, ""
			s.Started = now.Add(-11 * time.Minute)
		}, "stalled"},
		{"never archived, just started", func(s *archiverState) { s.LastArchived, s.LastArchivedWAL = nil, ""; s.Started = now.Add(-time.Minute) }, ""},
		{"no archive_timeout never stalls by time", func(s *archiverState) { s.Timeout = 0; s.LastArchived = ago(time.Hour) }, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := base
			tt.change(&s)
			fields, behind := s.archiveLag()
			if behind != (tt.reason != "") || behind && fields["reason"] != tt.reason {
				t.Fatalf("behind=%v fields=%v, want reason %q", behind, fields, tt.reason)
			}
		})
	}
}

// TestArchiveLagRaisesAndResolvesOnce: behind raises a critical signal each run; recovery resolves once and a healthy
// server then writes nothing. The migrated configuration carries the default rule, and the test server does not archive, so the real read must report archiving off.
func TestArchiveLagRaisesAndResolvesOnce(t *testing.T) {
	db := openSpendDB(t)
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	failed := now.Add(-time.Second)
	behind := archiverState{Mode: "on", Now: now, Started: now.Add(-time.Hour), LastFailed: &failed, FailedCount: 3}
	healthy := archiverState{Mode: "on", Now: now, Started: now.Add(-time.Hour)}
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
	if _, behind := s.archiveLag(); behind {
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
