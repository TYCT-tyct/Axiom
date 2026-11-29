package backup

import (
	"errors"
	"fmt"
	osexec "os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestReplayReached runs deploy/postgres/wal-segment.sh, the arithmetic behind pitr.sh's refusal to promote a restore
// that stopped short of the repository's newest segment. The case that matters is the boundary: a segment closed by
// pg_switch_wal ends replay on the first byte of the next one, and that next segment must not count as replayed.
func TestReplayReached(t *testing.T) {
	const seg = 16 << 20
	const newest = "000000010000000000000007" // segment 7
	for _, c := range []struct {
		name string
		lsn  int64
		want bool
	}{
		{"ends in the middle of the newest segment", 7*seg + 100, true},
		{"ends in the middle of the one before it", 6*seg + 100, false},
		{"ends at the boundary after a switch, the next segment missing", 7 * seg, false},
		{"ends at the boundary after the newest segment was replayed", 8 * seg, true},
		{"ends on the last byte of the newest segment", 8*seg - 1, true},
		{"ends on the first byte of the newest segment", 7*seg + 1, true},
		{"has replayed nothing", 0, false},
	} {
		script := fmt.Sprintf(`. %s; w=$(segment_of_name %s); [ "$w" = 7 ] || exit 2; replay_reached %d "$w"`,
			filepath.Join("..", "..", "..", "deploy", "postgres", "wal-segment.sh"), newest, c.lsn)
		//nolint:gosec // the script is built from this test's own constants
		out, err := osexec.CommandContext(t.Context(), "sh", "-c", script).CombinedOutput()
		if code := exitCode(err); code == 2 {
			t.Fatalf("%s: segment_of_name gave the wrong segment: %s", c.name, strings.TrimSpace(string(out)))
		}
		if got := err == nil; got != c.want {
			t.Errorf("%s: reached = %v, want %v", c.name, got, c.want)
		}
	}
}

func exitCode(err error) int {
	var exit *osexec.ExitError
	if err != nil && errors.As(err, &exit) {
		return exit.ExitCode()
	}
	return 0
}
