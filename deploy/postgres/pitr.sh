#!/bin/sh
# Point-in-time restore: fetch the newest base backup into this container's empty data directory, replay WAL up to
# AXIOM_PITR_TARGET (or, for "latest", to the end of the archive), promote, and start PostgreSQL (docs/ops/backup-restore.md「时间点恢复」).
#
# This runs in a container of its own with a fresh volume, never in the source database's container: a restore writes
# every file of the cluster, and starting from an empty directory is the only state the runbook can check. A second start
# on a directory that already holds the restored cluster is refused instead of silently starting it, because the target
# time is an input, not a property of the data.
set -eu

. /usr/local/bin/wal-path.sh
. /usr/local/bin/wal-segment.sh
PGBACKREST_REPO1_PATH=$(wal_repo_path)
export PGBACKREST_REPO1_PATH

[ -n "${PGBACKREST_REPO1_S3_BUCKET:-}" ] || {
	printf 'pitr: PGBACKREST_REPO1_S3_BUCKET is not set: there is no archive to restore from\n' >&2
	exit 1
}
[ -n "${AXIOM_PITR_TARGET:-}" ] || {
	printf 'pitr: set AXIOM_PITR_TARGET to the time to restore to, for example 2026-10-30 12:00:00+00, or latest for the end of the archive\n' >&2
	exit 1
}
if [ -n "$(ls -A "$PGDATA" 2>/dev/null)" ]; then
	printf 'pitr: %s is not empty; remove the restore volume to restore again\n' "$PGDATA" >&2
	exit 1
fi

# pgBackRest wants the path to exist; the volume is owned by this container's user, so creating it here is enough.
mkdir -p "$PGDATA"
# "latest" is the disaster path. Invariant: a restore with latest either reaches the last archived WAL of the newest
# timeline in the repository or fails; it never reports a writable server that stopped short. A time target past the last
# archived record cannot do this (PostgreSQL stops with "recovery ended before configured recovery target was reached"),
# and --type=default would promote at the first segment it cannot read, so latest restores as a standby, waits for replay
# to drain the archive, checks where it stopped against the repository, and only then promotes.
if [ "$AXIOM_PITR_TARGET" = latest ]; then
	pgbackrest --stanza=axiom --pg1-path="$PGDATA" --type=standby --target-timeline=latest \
		--log-level-console=info restore
	# The newest archived segment, with its timeline in the first eight characters.
	newest=$(pgbackrest --stanza=axiom info --output=json | grep -o '"max":"[0-9A-F]\{24\}"' | tail -1 | cut -d'"' -f4)
	[ -n "$newest" ] || {
		printf 'pitr: the repository reports no archived WAL\n' >&2
		exit 1
	}
	docker-entrypoint.sh postgres &
	server=$!
	trap 'kill -TERM "$server" 2>/dev/null' TERM INT
	fail() {
		printf 'pitr: latest restore refused: %s\n' "$1" >&2
		kill -TERM "$server" 2>/dev/null || true
		wait "$server" || true
		exit 1
	}
	psql_value() { psql -X -U postgres -d postgres -Atc "$1" 2>/dev/null; }
	# The standby retries a missing segment every few seconds, so a replay position that has not moved for 15 seconds
	# has drained everything the repository gives it. Until the server first accepts a connection (it does so only once
	# recovery is consistent, which after a big base backup and much WAL can take hours) nothing is timed: the only way to
	# fail then is the server exiting, which a FATAL or PANIC in recovery does. After that, a restore that keeps
	# advancing is never cut off; one that reports no position for stall_limit seconds is.
	stall_limit=1800
	last="" still=0 idle=0 connected=0
	while [ "$still" -lt 5 ]; do
		kill -0 "$server" 2>/dev/null || fail "the server exited during recovery"
		sleep 3
		if [ "$connected" = 0 ]; then
			psql_value "SELECT 1" >/dev/null || continue
			connected=1
		fi
		lsn=$(psql_value "SELECT pg_last_wal_replay_lsn() - '0/0'::pg_lsn") || lsn=""
		if [ -n "$lsn" ] && [ "$lsn" = "$last" ]; then still=$((still + 1)); else still=0; fi
		if [ -n "$lsn" ] && [ "$lsn" != "$last" ]; then idle=0; else idle=$((idle + 3)); fi
		last=$lsn
		[ "$idle" -lt "$stall_limit" ] || fail "replay made no progress for $stall_limit seconds"
	done
	[ -n "$last" ] || fail "the server never reported a replay position"
	want=$(segment_of_name "$newest")
	replay_reached "$last" "$want" || fail "replay ended at byte $last, short of segment $want; the repository holds $newest"
	# PostgreSQL follows the newest timeline only through its .history file; a timeline whose file is not in the
	# repository would be replayed as if it never forked.
	timeline=$((0x$(printf %s "$newest" | cut -c1-8)))
	known=$(ls "$PGDATA"/pg_wal/*.history 2>/dev/null | sed 's#.*/\([0-9A-F]\{8\}\)\.history#\1#' | sort | tail -1)
	known=$((0x${known:-00000001}))
	[ "$known" -ge "$timeline" ] || fail "the repository holds WAL of timeline $timeline but no history file for it"
	psql_value "SELECT pg_promote(true, 120)" >/dev/null || fail "promotion failed"
	wait "$server"
	exit $?
fi
pgbackrest --stanza=axiom --pg1-path="$PGDATA" --type=time --target="$AXIOM_PITR_TARGET" \
	--target-action=promote --log-level-console=info restore

# The restored cluster carries pgBackRest's restore_command in postgresql.auto.conf; PostgreSQL replays up to the target
# and promotes. It starts without archive_mode: this instance is for verification, and its WAL must not enter the
# repository of the database it was restored from.
exec docker-entrypoint.sh postgres
