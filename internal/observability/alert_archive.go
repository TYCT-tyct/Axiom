package observability

import (
	"context"
	"strconv"
	"time"
	"uuid"

	"axiom/internal/platform/alert"
	"axiom/internal/platform/pg"
)

const (
	archiveLagKind = "observability.archive_lag"
	archiveLagKey  = "wal"

	// archiveStallFactor is how many archive_timeout periods may pass without an archived segment while WAL is being
	// written: archive_timeout forces a segment out every period, so one more period covers the upload and a late run.
	archiveStallFactor = 2
)

// archiverState is what the alert reads from the database; evaluating it is pure so the table test can set every
// field without a server that archives.
type archiverState struct {
	Mode            string // archive_mode: off, on or always
	Timeout         time.Duration
	Now, Started    time.Time // Started is the postmaster start, the epoch of a server that never archived
	LastArchived    *time.Time
	LastFailed      *time.Time
	FailedCount     int64
	LastArchivedWAL string // newest archived file name; only a 24-hex segment tells how far archiving got
	CurrentLSN      int64  // pg_current_wal_lsn as a byte position
	SegmentSize     int64
	InRecovery      bool
}

// archiveLag reports whether WAL archiving has fallen behind, and the fields to alert with. Archiving is behind when
// the last attempt failed after the last success, or when WAL was written beyond the newest archived segment and no
// segment arrived for archiveStallFactor times archive_timeout. A server that is off or in recovery never alerts, and
// one without archive_timeout never stalls by time, only by failure.
func (s archiverState) archiveLag() (map[string]string, bool) {
	if s.Mode == "off" || s.InRecovery {
		return nil, false
	}
	since := s.Started
	if s.LastArchived != nil {
		since = *s.LastArchived
	}
	age := s.Now.Sub(since)
	failing := s.LastFailed != nil && (s.LastArchived == nil || s.LastFailed.After(*s.LastArchived))
	stalled := s.Timeout > 0 && age > archiveStallFactor*s.Timeout && s.walWrittenBeyondArchive()
	if !failing && !stalled {
		return nil, false
	}
	reason := "stalled"
	if failing {
		reason = "failing"
	}
	return map[string]string{
		"reason":      reason,
		"lag_seconds": strconv.FormatInt(int64(age/time.Second), 10),
		"failed":      strconv.FormatInt(s.FailedCount, 10),
	}, true
}

// walWrittenBeyondArchive is true when the server's WAL position is past the end of the newest archived segment. A name
// that is not a segment (never archived, a history or backup file) cannot place the archive, so WAL counts as written.
func (s archiverState) walWrittenBeyondArchive() bool {
	name := s.LastArchivedWAL
	if len(name) != 24 || s.SegmentSize <= 0 {
		return true
	}
	log, err1 := strconv.ParseUint(name[8:16], 16, 32)
	seg, err2 := strconv.ParseUint(name[16:24], 16, 32)
	if err1 != nil || err2 != nil {
		return true
	}
	end := int64(log)<<32 + int64(seg+1)*s.SegmentSize
	return s.CurrentLSN > end
}

func readArchiverState(ctx context.Context, tx pg.Tx) (archiverState, error) {
	var s archiverState
	var timeoutSeconds int64
	err := tx.QueryRow(ctx, `SELECT current_setting('archive_mode'), extract(epoch FROM current_setting('archive_timeout')::interval)::bigint,
 now(), pg_postmaster_start_time(), a.last_archived_time, a.last_failed_time, a.failed_count, coalesce(a.last_archived_wal,''),
 pg_is_in_recovery(), pg_size_bytes(current_setting('wal_segment_size')),
 CASE WHEN pg_is_in_recovery() THEN 0 ELSE pg_wal_lsn_diff(pg_current_wal_lsn(),'0/0')::bigint END
 FROM pg_stat_archiver a`).Scan(&s.Mode, &timeoutSeconds, &s.Now, &s.Started, &s.LastArchived, &s.LastFailed, &s.FailedCount,
		&s.LastArchivedWAL, &s.InRecovery, &s.SegmentSize, &s.CurrentLSN)
	s.Timeout = time.Duration(timeoutSeconds) * time.Second
	return s, err
}

// checkArchiveLag raises observability.archive_lag while archiving is behind and resolves it once it is not, so the
// loss window after a host loss (WAL not yet in the bucket) stays visible. It raises on every run while behind, which
// keeps the event's fields current; it resolves only when an event or an unconsumed signal could be open, so a healthy
// server does not write a signal a minute.
func checkArchiveLag(ctx context.Context, tx pg.Tx) error {
	s, err := readArchiverState(ctx, tx)
	if err != nil {
		return err
	}
	return applyArchiveLag(ctx, tx, s)
}

func applyArchiveLag(ctx context.Context, tx pg.Tx, s archiverState) error {
	if fields, behind := s.archiveLag(); behind {
		return alert.Persist(ctx, tx, uuid.NewV7(), alert.Signal{Kind: archiveLagKind, Key: archiveLagKey, Severity: "critical", Fields: fields})
	}
	var open bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM observability.alert_events WHERE kind=$1 AND key=$2 AND resolved_at IS NULL)
 OR EXISTS(SELECT FROM platform.alert_signals WHERE body->>'kind'=$1 AND body->>'key'=$2 AND body->>'resolved' IS DISTINCT FROM 'true')`,
		archiveLagKind, archiveLagKey).Scan(&open); err != nil || !open {
		return err
	}
	return alert.Persist(ctx, tx, uuid.NewV7(), alert.Signal{Kind: archiveLagKind, Key: archiveLagKey, Severity: "info", Resolved: true})
}
