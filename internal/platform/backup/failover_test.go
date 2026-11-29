package backup

import (
	"context"
	"fmt"
	osexec "os/exec"
	"strings"
	"testing"
	"time"

	"github.com/testcontainers/testcontainers-go"

	"axiom/internal/platform/containertest"
)

// ledgerReconcile is the drill's mechanical reconciliation: one line that changes whenever a committed transaction or
// any entry (its transaction, account or amount) differs. Every transaction has two entries that cancel, so a
// half-restored transaction shows as a non-zero sum or a wrong entry count, and two accounts swapped inside a
// transaction still change the entry hash.
const ledgerReconcile = `SELECT count(*) || ' txns, ' || (SELECT count(*) FROM drill_entry) || ' entries, sum ' ||
	(SELECT coalesce(sum(amount), 0) FROM drill_entry) || ', ids ' || md5(string_agg(id::text, ',' ORDER BY id)) ||
	', entries ' || (SELECT md5(string_agg(txn_id || ':' || account || ':' || amount, ',' ORDER BY txn_id, account)) FROM drill_entry)
	FROM drill_txn`

// TestKillPrimaryRecovery is the recovery drill of docs/ops/backup-restore.md「故障与恢复演练」: the primary is killed
// while a transaction is open, and the two ways back are checked against the rows the primary had committed.
//
//  1. Crash: the same volume is restarted. Every committed transaction survives and the open one is gone.
//  2. Loss of the host: the volume is gone, and a second container restores the base backup and WAL from the bucket.
//     Everything up to the target comes back; what was committed after the last archived segment (at most
//     archive_timeout, 300 s) is the documented loss of a restore and exists in no bucket.
//
// There is no standby (#642), so this is the whole failover the design offers; the numbers it logs are the RTO inputs.
func TestKillPrimaryRecovery(t *testing.T) {
	ctx := t.Context()
	s3 := containertest.StartSeaweedFS(t, bucket)
	source := startPostgres(t, ctx, "", false, backupEnv(s3), map[string]string{
		"POSTGRES_DB":       "axiom",
		"POSTGRES_PASSWORD": sourcePassword,
	})
	exec(t, ctx, source, "pgbackrest", "--stanza="+stanza, "stanza-create")
	exec(t, ctx, source, "pgbackrest", "--stanza="+stanza, "check")
	sql(t, ctx, source, "CREATE TABLE drill_txn (id bigint PRIMARY KEY, key text NOT NULL UNIQUE)")
	sql(t, ctx, source, "CREATE TABLE drill_entry (txn_id bigint NOT NULL REFERENCES drill_txn, account int NOT NULL, amount bigint NOT NULL)")
	exec(t, ctx, source, "/usr/local/bin/basebackup.sh")
	time.Sleep(time.Second) // a recovery target must fall in a later second than the backup's stop

	settle(t, ctx, source, 1, 1000)
	beforeCrash := sql(t, ctx, source, ledgerReconcile)

	crashAndRestart(t, ctx, source, beforeCrash)

	// The target falls between two commits inside archived WAL, as in TestPointInTimeRestore: a target after the last
	// archived record ends recovery before reaching it, which PostgreSQL treats as a failure. The 100 transactions after
	// it are in the archive but must not come back.
	settle(t, ctx, source, 1001, 1500)
	target := sql(t, ctx, source, "SELECT clock_timestamp()")
	atTarget := sql(t, ctx, source, ledgerReconcile)
	settle(t, ctx, source, 1501, 1600)
	archived := sql(t, ctx, source, "SELECT pg_walfile_name(l - 1) FROM (SELECT pg_switch_wal() AS l) s")
	waitArchived(t, ctx, source, archived)
	atArchiveEnd := sql(t, ctx, source, ledgerReconcile)
	// Committed after the last archived segment: the host-loss window (at most archive_timeout, 300 s). It is in no
	// bucket, so no restore can return it.
	settle(t, ctx, source, 1601, 1650)

	kill(t, ctx, source)
	restoreStart := time.Now()
	env := backupEnv(s3)
	env["AXIOM_PITR_TARGET"] = target
	restore := startPostgres(t, ctx, source.Image, true, env, nil)
	waitPromoted(t, ctx, restore)
	t.Logf("restore from the bucket to the target, WAL replayed from the base backup: %s",
		time.Since(restoreStart).Round(time.Millisecond))
	if got := sql(t, ctx, restore, ledgerReconcile); got != atTarget {
		t.Fatalf("restored ledger is %q, committed at the archived target was %q", got, atTarget)
	}
	if got := sql(t, ctx, restore, "SELECT count(*) FROM drill_txn WHERE id > 1500"); got != "0" {
		t.Fatalf("%s transactions after the target (archived or lost with the host) came back", got)
	}

	if err := restore.Stop(ctx, nil); err != nil {
		t.Fatalf("stop the target restore: %v", err)
	}

	// The disaster path: no target, everything the archive holds, which is every transaction up to the last archived
	// segment and none of the 50 after it.
	latestStart := time.Now()
	env["AXIOM_PITR_TARGET"] = "latest"
	latest := startPostgres(t, ctx, source.Image, true, env, nil)
	waitPromoted(t, ctx, latest)
	t.Logf("restore from the bucket to the end of the archive: %s", time.Since(latestStart).Round(time.Millisecond))
	if got := sql(t, ctx, latest, ledgerReconcile); got != atArchiveEnd {
		t.Fatalf("latest restore is %q, committed up to the last archived segment was %q", got, atArchiveEnd)
	}
	secondHostLoss(t, ctx, source, latest, env, atArchiveEnd)
}

// timelineQuery is the timeline the server writes WAL on; the control file's checkpoint timeline lags a fast promotion.
const timelineQuery = "SELECT ltrim(substr(pg_walfile_name(pg_current_wal_insert_lsn()), 1, 8), '0')"

// settle commits transactions from..to, each a pair of entries that cancel.
func settle(t *testing.T, ctx context.Context, ctr *testcontainers.DockerContainer, from, to int) {
	t.Helper()
	sql(t, ctx, ctr, fmt.Sprintf(`WITH t AS (INSERT INTO drill_txn SELECT g, 'k' || g FROM generate_series(%d, %d) g RETURNING id)
		INSERT INTO drill_entry SELECT id, a, amt FROM t, LATERAL (VALUES (1, id), (2, -id)) AS e(a, amt)`, from, to))
}

// kill stops the container's server without a shutdown: SIGKILL to the whole container, which is what a lost host looks
// like to PostgreSQL. Stop would send SIGTERM and let it checkpoint.
func kill(t *testing.T, ctx context.Context, ctr *testcontainers.DockerContainer) {
	t.Helper()
	//nolint:gosec // the arguments are a fixed command and the id of a container this test started
	if out, err := osexec.CommandContext(ctx, "docker", "kill", "--signal", "KILL", ctr.GetContainerID()).CombinedOutput(); err != nil {
		t.Fatalf("kill the primary: %v\n%s", err, strings.TrimSpace(string(out)))
	}
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Minute)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(250 * time.Millisecond)
	}
}

// crashAndRestart kills the primary with a transaction open and restarts it on the same volume: the committed ledger must
// be exactly what it was, and the open transaction gone.
func crashAndRestart(t *testing.T, ctx context.Context, source *testcontainers.DockerContainer, beforeCrash string) {
	t.Helper()
	// An open transaction at the moment of the kill: it must not be visible afterwards.
	inFlight := make(chan error, 1) // the session dies with the kill; nobody reads its error
	go func() {
		_, err := command(ctx, source, "psql", "-U", "postgres", "-d", "axiom", "-c",
			"BEGIN; INSERT INTO drill_txn VALUES (999999, 'in-flight'); SET application_name = 'inserted'; SELECT pg_sleep(600)")
		inFlight <- err
	}()
	// The marker is set by a statement that runs after the INSERT, so the row is written, and uncommitted, once it shows.
	waitFor(t, "the in-flight transaction to insert", func() bool {
		return sql(t, ctx, source, "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'inserted'") == "1"
	})

	crashStart := time.Now()
	kill(t, ctx, source)
	if err := source.Start(ctx); err != nil {
		t.Fatalf("restart the killed primary: %v", err)
	}
	waitFor(t, "the primary to recover", func() bool {
		_, err := trySQL(ctx, source, "SELECT 1")
		return err == nil
	})
	t.Logf("crash recovery on the same volume: %s", time.Since(crashStart).Round(time.Millisecond))
	if got := sql(t, ctx, source, ledgerReconcile); got != beforeCrash {
		t.Fatalf("after the crash the ledger is %q, committed before it was %q", got, beforeCrash)
	}
}

// secondHostLoss covers takeover followed by a second host loss before the next full backup.
func secondHostLoss(t *testing.T, ctx context.Context, source, latest *testcontainers.DockerContainer, env map[string]string, atArchiveEnd string) {
	t.Helper()
	// Takeover, then a second host loss before the next full backup. The takeover host promoted with archiving off, so
	// the new timeline's history file is only in its pg_wal; pushing it is what post-takeover.sh does, and without it a
	// restore from the old full backup would not know the timeline exists. The takeover itself (swapping volumes,
	// runbook step 6) is not scripted and cannot be done between containers of this test, so the drill covers the part
	// that decides the outcome: the history file's round trip through the repository, and that the next latest restore
	// forks from the timeline it names.
	if got := sql(t, ctx, latest, timelineQuery); got != "2" {
		t.Fatalf("the first latest restore is on timeline %s, want 2", got)
	}
	exec(t, ctx, latest, "sh", "-c", `pgbackrest --stanza=`+stanza+` archive-push "$PGDATA"/pg_wal/00000002.history && pgbackrest --stanza=`+stanza+` archive-get 00000002.history /tmp/history-probe`)
	again := startPostgres(t, ctx, source.Image, true, env, nil)
	waitPromoted(t, ctx, again)
	if got := sql(t, ctx, again, ledgerReconcile); got != atArchiveEnd {
		t.Fatalf("second latest restore is %q, committed up to the last archived segment was %q", got, atArchiveEnd)
	}
	if got := sql(t, ctx, again, timelineQuery); got != "3" {
		t.Fatalf("the second latest restore is on timeline %s, want 3: it did not follow the pushed history file", got)
	}
}
