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
# "latest" is the disaster path: no target, so recovery replays every archived record and the server promotes at the end
# of the archive. A time target past the last archived record cannot do this: PostgreSQL stops with "recovery ended
# before configured recovery target was reached".
if [ "$AXIOM_PITR_TARGET" = latest ]; then
	pgbackrest --stanza=axiom --pg1-path="$PGDATA" --type=default --target-timeline=latest \
		--log-level-console=info restore
else
	pgbackrest --stanza=axiom --pg1-path="$PGDATA" --type=time --target="$AXIOM_PITR_TARGET" \
		--target-action=promote --log-level-console=info restore
fi

# The restored cluster carries pgBackRest's restore_command in postgresql.auto.conf; PostgreSQL replays up to the target
# and promotes. It starts without archive_mode: this instance is for verification, and its WAL must not enter the
# repository of the database it was restored from.
exec docker-entrypoint.sh postgres
