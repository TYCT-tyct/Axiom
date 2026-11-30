#!/bin/sh
# WAL segment arithmetic for pitr.sh, sourced so a test can run it on its own (internal/platform/backup/wal_segment_test.go).
# 16 MiB segments, the image's default.

# segment_of_name prints the segment number a WAL file name stands for: eight characters of timeline, then the log and the
# segment within it (256 segments of 16 MiB to a log).
segment_of_name() {
	echo $((0x$(printf %s "$1" | cut -c9-16) * 256 + 0x$(printf %s "$1" | cut -c17-24)))
}

# replay_reached succeeds when the last byte replayed lies in segment $2 or a later one. $1 is the replay end position in
# bytes: the end of the last record, which is the first byte of the next segment when that record closed a segment (a
# pg_switch_wal), so it is the byte before it, not the position itself, that names the segment replay got into. A position
# of 0 has replayed nothing.
replay_reached() {
	[ "$1" -gt 0 ] && [ $((($1 - 1) / 16777216)) -ge "$2" ]
}
