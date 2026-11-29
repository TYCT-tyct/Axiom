package main

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

// The budgets of docs/performance.md the load test is judged against. At scale 1 each one is a pass or a fail in the
// report and fails the run; below 1 the counts and times are shrunk, so the numbers are not comparable and no budget is
// applied. Only figures the docs state as numbers are here: the node's memory per stream has no stated limit.
const (
	firstByteOverheadP95 = 30 * time.Millisecond // architecture.md「底线指标」: gateway first-byte overhead p95
	concurrentStreams    = 5000                  // architecture.md「底线指标」: streams on one core node
)

// hotSettleP95 is the settlement tail p95 of the hot account at each worker count: back to what it was before #507
// (performance.md「怎么验证」), not the 10 ms of one settlement holding the account alone.
var hotSettleP95 = map[int]time.Duration{100: 286 * time.Millisecond, 400: 443 * time.Millisecond}

// budgetVerdict is one budget's line in the report.
type budgetVerdict struct {
	Budget string
	Got    string
	Pass   bool
}

func (v budgetVerdict) String() string {
	result := "PASS"
	if !v.Pass {
		result = "FAIL"
	}
	return fmt.Sprintf("%s  %s (got %s)", result, v.Budget, v.Got)
}

// checkBudgets judges the rows of a scale-1 run. A row a budget needs that is missing fails it: a budget no run can
// read is not met.
func checkBudgets(rows []loadRow) []budgetVerdict {
	find := func(prefix string) (loadRow, bool) {
		for _, r := range rows {
			if strings.HasPrefix(r.Scenario, prefix) {
				return r, true
			}
		}
		return loadRow{}, false
	}
	var out []budgetVerdict
	streams := fmt.Sprintf("%d concurrent streams, all read to their last event", concurrentStreams)
	overhead := fmt.Sprintf("first-byte overhead p95 <= %s (scenario 1)", firstByteOverheadP95)
	if r, ok := find("1. "); !ok {
		out = append(out, budgetVerdict{streams, "no scenario 1 row", false}, budgetVerdict{overhead, "no scenario 1 row", false})
	} else {
		got := fmt.Sprintf("%d of %d calls done, %d failed", r.Done, r.Calls, r.Failed)
		out = append(out, budgetVerdict{streams, got, r.Calls >= concurrentStreams && r.Done == r.Calls && r.Failed == 0})
		p95 := r.Overhead.quantile(0.95)
		out = append(out, budgetVerdict{overhead, ms(p95) + " ms", len(r.Overhead) > 0 && p95 <= firstByteOverheadP95})
	}
	for _, workers := range []int{100, 400} {
		want := hotSettleP95[workers]
		r, ok := find(fmt.Sprintf("4. one account, %d workers", workers))
		got, pass := "no row", false
		if ok && len(r.Settle) > 0 {
			got = ms(r.Settle.quantile(0.95)) + " ms"
			pass = r.Settle.quantile(0.95) <= want
		}
		out = append(out, budgetVerdict{fmt.Sprintf("hot account, %d workers: settlement tail p95 <= %s", workers, want), got, pass})
	}
	return out
}

func TestCheckBudgets(t *testing.T) {
	lat := func(n ...int) latencies {
		var l latencies
		for _, v := range n {
			l = append(l, time.Duration(v)*time.Millisecond)
		}
		return l
	}
	rows := func(overhead, settle100, settle400 latencies, done int) []loadRow {
		return []loadRow{
			{Scenario: "1. 5000 concurrent streams", Calls: 5000, Done: done, Overhead: overhead},
			{Scenario: "4. one account, 100 workers making 1 s calls", Settle: settle100},
			{Scenario: "4. one account, 400 workers making 1 s calls", Settle: settle400},
		}
	}
	for _, c := range []struct {
		name string
		rows []loadRow
		fail int // how many verdicts fail
	}{
		{"all within", rows(lat(5, 29), lat(100, 286), lat(443), 5000), 0},
		{"overhead over", rows(lat(5, 31), lat(100), lat(100), 5000), 1},
		{"a stream short", rows(lat(5), lat(100), lat(100), 4999), 1},
		{"hot account over", rows(lat(5), lat(287), lat(444), 5000), 2},
		{"no rows", nil, 4},
	} {
		fail := 0
		for _, v := range checkBudgets(c.rows) {
			if !v.Pass {
				fail++
			}
			if got := strings.HasPrefix(v.String(), "PASS"); got != v.Pass {
				t.Errorf("%s: line %q does not say %v", c.name, v, v.Pass)
			}
		}
		if fail != c.fail {
			t.Errorf("%s: %d budgets fail, want %d", c.name, fail, c.fail)
		}
	}
}
