#!/bin/sh
# Run once on a database that took over from a restore (docs/ops/backup-restore.md「时间点恢复」), after it has started
# with archiving on. The promotion that made its timeline happened while archiving was off, so the timeline's .history
# file was never queued for the repository, and a later restore with latest from an older full backup would replay the
# old timeline and miss every commit made since. This pushes the file, proves the repository can serve it back, and takes
# a full backup so the next restore starts on the new timeline.
set -eu

. /usr/local/bin/wal-path.sh
PGBACKREST_REPO1_PATH=$(wal_repo_path)
export PGBACKREST_REPO1_PATH

[ "$(psql -X -U postgres -d postgres -Atc 'SHOW archive_mode')" = on ] || {
	printf 'post-takeover: archive_mode is off; start the database through its normal entrypoint first\n' >&2
	exit 1
}
history=$(ls "$PGDATA"/pg_wal/*.history 2>/dev/null | sort | tail -1)
[ -n "$history" ] || {
	printf 'post-takeover: no timeline history file in pg_wal; this database has not been promoted\n' >&2
	exit 1
}
name=$(basename "$history")
pgbackrest --stanza=axiom archive-push "$history"
probe=$(mktemp)
trap 'rm -f "$probe"' EXIT
pgbackrest --stanza=axiom archive-get "$name" "$probe" || {
	printf 'post-takeover: %s was pushed but the repository does not return it\n' "$name" >&2
	exit 1
}
exec /usr/local/bin/basebackup.sh
