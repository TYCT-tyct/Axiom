package observability

import (
	"context"
	"strconv"
	"time"
	"uuid"

	"axiom/internal/platform/alert"
	"axiom/internal/platform/jsonx"
	"axiom/internal/platform/pg"
)

const (
	archiveLagKind   = "observability.archive_lag"
	archiveLagKey    = "wal"
	archiveLagSource = "observability.archive_lag"

	// archiveStallFactor is how many archive_timeout periods an archive position may stay put while WAL lies beyond it:
	// archive_timeout forces a segment out every period, so one more period covers the upload and a late run.
	archiveStallFactor = 2
)

// archiverState is what the alert reads from the database; evaluating it is pure so the table test can set every
// field without a server that archives. Failure is read from WAL order, never from timestamps, so a clock that moves
// back cannot hide a failure or keep one open.
type archiverState struct {
	Mode            string // archive_mode: off, on or always
	Timeout         time.Duration
	Now             time.Time
	LastArchived    *time.Time // display only
	FailedCount     int64
	LastArchivedWAL string // newest archived file name
	LastFailedWAL   string // newest file that failed to archive
	CurrentLSN      int64  // pg_current_wal_lsn as a byte position
	SegmentSize     int64
	InRecovery      bool
}

// archivePosition is the alert's memory between runs, kept with the alert signals (alert.LockPosition): whether an
// incident is raised, and when the archive was first seen at Wal with WAL beyond it. Losing it only delays an alarm.
type archivePosition struct {
	Raised bool       `json:"raised"`
	Wal    string     `json:"wal,omitempty"`
	Since  *time.Time `json:"since,omitempty"`
}

// segment splits a 24-hex WAL segment name into its position, and reports false for anything else (a .history, .backup
// or .partial file, or no name), which cannot place the archive.
func segment(name string) (log, seg uint64, ok bool) {
	if len(name) != 24 {
		return 0, 0, false
	}
	log, err1 := strconv.ParseUint(name[8:16], 16, 32)
	seg, err2 := strconv.ParseUint(name[16:24], 16, 32)
	return log, seg, err1 == nil && err2 == nil
}

// archiveLag reports whether WAL archiving is behind, and the fields to alert with; it moves p's first-seen time.
// Archiving is behind when
//   - the newest failed segment is newer than the newest archived one (failing), or
//   - WAL lies beyond the end of the newest archived segment and that archive position has not moved for
//     archiveStallFactor times archive_timeout since this job first saw it so (stalled). Timing from the first sighting,
//     not the last archive, keeps an idle server that has just taken a write from alarming before archive_timeout can
//     have cut a segment.
//
// A server that is off or in recovery never alerts. Names that are not segments (reset statistics, history files)
// mean unknown, and unknown never alerts until a new observation. Without archive_timeout only failure alerts.
func (s archiverState) archiveLag(p *archivePosition) (map[string]string, bool) {
	if s.Mode == "off" || s.InRecovery {
		p.Wal, p.Since = "", nil
		return nil, false
	}
	failing := s.failing()
	stalled := s.stalled(p)
	if !failing && !stalled {
		return nil, false
	}
	reason := "stalled"
	if failing {
		reason = "failing"
	}
	fields := map[string]string{"reason": reason, "failed": strconv.FormatInt(s.FailedCount, 10)}
	if s.LastArchived != nil {
		fields["lag_seconds"] = strconv.FormatInt(int64(s.Now.Sub(*s.LastArchived)/time.Second), 10)
	}
	return fields, true
}

// failing: a segment failed that is newer than the newest archived one. A failure with nothing archived since the
// statistics began counts too; a missing or non-segment failed name does not.
func (s archiverState) failing() bool {
	if _, _, ok := segment(s.LastFailedWAL); !ok {
		return false
	}
	if s.LastArchivedWAL == "" {
		return true
	}
	if _, _, ok := segment(s.LastArchivedWAL); !ok {
		return false
	}
	return s.LastFailedWAL > s.LastArchivedWAL
}

func (s archiverState) stalled(p *archivePosition) bool {
	log, seg, ok := segment(s.LastArchivedWAL)
	if !ok || s.SegmentSize <= 0 || s.CurrentLSN <= int64(log)<<32+int64(seg+1)*s.SegmentSize {
		p.Wal, p.Since = "", nil
		return false
	}
	if p.Wal != s.LastArchivedWAL || p.Since == nil {
		since := s.Now
		p.Wal, p.Since = s.LastArchivedWAL, &since
		return false
	}
	return s.Timeout > 0 && s.Now.Sub(*p.Since) > archiveStallFactor*s.Timeout
}

func readArchiverState(ctx context.Context, tx pg.Tx) (archiverState, error) {
	var s archiverState
	var timeoutSeconds int64
	err := tx.QueryRow(ctx, `SELECT current_setting('archive_mode'), extract(epoch FROM current_setting('archive_timeout')::interval)::bigint,
 now(), a.last_archived_time, a.failed_count, coalesce(a.last_archived_wal,''), coalesce(a.last_failed_wal,''),
 pg_is_in_recovery(), pg_size_bytes(current_setting('wal_segment_size')),
 CASE WHEN pg_is_in_recovery() THEN 0 ELSE pg_wal_lsn_diff(pg_current_wal_lsn(),'0/0')::bigint END
 FROM pg_stat_archiver a`).Scan(&s.Mode, &timeoutSeconds, &s.Now, &s.LastArchived, &s.FailedCount,
		&s.LastArchivedWAL, &s.LastFailedWAL, &s.InRecovery, &s.SegmentSize, &s.CurrentLSN)
	s.Timeout = time.Duration(timeoutSeconds) * time.Second
	return s, err
}

// checkArchiveLag raises observability.archive_lag while archiving is behind and resolves it once it is not, so the
// loss window after a host loss (WAL not yet in the bucket) stays visible. It raises on every run while behind, which
// keeps the event's fields current, and resolves once: the position says whether an incident is raised, so a healthy
// server neither writes a signal nor scans the signal table.
func checkArchiveLag(ctx context.Context, tx pg.Tx) error {
	s, err := readArchiverState(ctx, tx)
	if err != nil {
		return err
	}
	return applyArchiveLag(ctx, tx, s)
}

func applyArchiveLag(ctx context.Context, tx pg.Tx, s archiverState) error {
	raw, err := alert.LockPosition(ctx, tx, archiveLagSource)
	if err != nil {
		return err
	}
	var p archivePosition
	if err = jsonx.Unmarshal(raw, &p); err != nil {
		return err
	}
	fields, behind := s.archiveLag(&p)
	switch {
	case behind:
		p.Raised = true
		err = alert.Persist(ctx, tx, uuid.NewV7(), alert.Signal{Kind: archiveLagKind, Key: archiveLagKey, Severity: "critical", Fields: fields})
	case p.Raised:
		p.Raised = false
		err = alert.Persist(ctx, tx, uuid.NewV7(), alert.Signal{Kind: archiveLagKind, Key: archiveLagKey, Severity: "info", Resolved: true})
	}
	if err != nil {
		return err
	}
	return alert.SavePosition(ctx, tx, archiveLagSource, p)
}
