package pg

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
)

// refuseInvalidIndexes fails the run while an index in Axiom's schemas is invalid. A CREATE INDEX CONCURRENTLY that
// fails leaves its index behind, named but invalid, and a rerun's IF NOT EXISTS would skip it and record the migration
// as applied without a usable index. It runs under the lock and before any pending migration: the migration that
// failed is not recorded yet, so once the index is dropped the rerun builds it again. Partitioned indexes are left to
// refuseInvalidAfterRun: no concurrent build makes one, and the migration that attaches their partitions may be pending.
func refuseInvalidIndexes(ctx context.Context, db *sql.DB, modules []Module) error {
	names, err := invalidIndexes(ctx, db, modules, "i")
	if err != nil || len(names) == 0 {
		return err
	}
	drops := make([]string, len(names))
	for i, name := range names {
		drops[i] = "DROP INDEX CONCURRENTLY " + name + ";"
	}
	return fmt.Errorf("invalid indexes, left by an interrupted CREATE INDEX CONCURRENTLY: run %s as axiom_owner, "+
		"then run axiom migrate again to build them", strings.Join(drops, " "))
}

// refuseInvalidAfterRun fails a run whose migrations all applied but left an index invalid, so the run is never reported
// successful without the indexes its migrations made. No statement fails for an index made ON ONLY a partitioned
// table whose partitions' indexes were not all attached; it stays invalid, and the queries it was for scan.
func refuseInvalidAfterRun(ctx context.Context, db *sql.DB, modules []Module) error {
	names, err := invalidIndexes(ctx, db, modules, "i", "I")
	if err != nil || len(names) == 0 {
		return err
	}
	return fmt.Errorf("the migrations applied but left invalid indexes: %s; an index ON ONLY a partitioned table is valid "+
		"once every partition's index is attached (ALTER INDEX … ATTACH PARTITION), in a later migration",
		strings.Join(names, ", "))
}

// invalidIndexes names the invalid indexes of the given kinds (pg_class.relkind) in Axiom's schemas, leaving out those
// on a table another session holds SHARE UPDATE EXCLUSIVE on: a concurrent build or REINDEX CONCURRENTLY in progress,
// such as maintenance, shows its index invalid until it finishes, and it is neither interrupted nor a migration's.
// pg_locks, not pg_stat_progress_create_index: the progress row's columns are hidden from a role that is not the
// building session's without pg_read_all_stats, while every role reads pg_locks. A VACUUM holds the same lock, so an
// index left invalid on a table being vacuumed escapes one check; the next run's check finds it.
func invalidIndexes(ctx context.Context, db *sql.DB, modules []Module, kinds ...string) ([]string, error) {
	rows, err := db.QueryContext(ctx, `SELECT format('%I.%I', n.nspname, c.relname) FROM pg_index i
		JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE NOT i.indisvalid AND n.nspname = ANY ($1) AND c.relkind::text = ANY ($2)
		AND NOT EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = i.indrelid AND l.mode = 'ShareUpdateExclusiveLock'
			AND l.granted AND l.pid <> pg_backend_pid())
		ORDER BY 1`,
		append([]string{queueSchema}, moduleNames(modules)...), kinds)
	if err != nil {
		return nil, fmt.Errorf("read the invalid indexes: %w", err)
	}
	var names []string
	for rows.Next() {
		var name string
		if err = rows.Scan(&name); err != nil {
			break
		}
		names = append(names, name)
	}
	if err = errors.Join(err, rows.Err(), rows.Close()); err != nil {
		return nil, fmt.Errorf("read the invalid indexes: %w", err)
	}
	return names, nil
}
