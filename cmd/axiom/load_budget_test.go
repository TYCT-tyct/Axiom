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

	// maxRefusedPercent is how much of a hot-account scenario the node may turn away (429/503) before its settlement
	// numbers stop speaking for the load: a tail measured on the few calls that got in is not the budget's tail.
	maxRefusedPercent = 1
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

// checkBudgets judges the rows of a scale-1 run, only for the scenarios the run selected (ran, by subtest name). A
// selected scenario whose row a budget needs is missing fails it: a budget no run can read is not met.
func checkBudgets(rows []loadRow, ran map[string]bool) []budgetVerdict {
	find := func(prefix string) (loadRow, bool) {
		for _, r := range rows {
			if strings.HasPrefix(r.Scenario, prefix) {
				return r, true
			}
		}
		return loadRow{}, false
	}
	var out []budgetVerdict
	if ran["1_streams"] {
		r, ok := find("1. ")
		out = append(out, streamBudgets(r, ok)...)
	}
	if ran["4_hot_account"] {
		for _, workers := range []int{100, 400} {
			r, ok := find(fmt.Sprintf("4. one account, %d workers", workers))
			out = append(out, hotBudget(workers, r, ok))
		}
	}
	return out
}

// streamBudgets judges scenario 1's row: the peak of open streams and the first-byte overhead.
func streamBudgets(r loadRow, found bool) []budgetVerdict {
	streams := fmt.Sprintf("%d streams open at once, all read to their last event", concurrentStreams)
	// The measured overhead includes the client, upstream and database sharing the machine, so it is an upper bound of
	// the gateway's own: a FAIL is a reason to look, a PASS is conclusive.
	overhead := fmt.Sprintf("first-byte overhead p95 <= %s (the measured value is an upper bound of the gateway's own)", firstByteOverheadP95)
	if !found {
		return []budgetVerdict{{streams, "no scenario 1 row", false}, {overhead, "no scenario 1 row", false}}
	}
	got := fmt.Sprintf("peak %d open, %d of %d calls done, %d failed", r.Open, r.Done, r.Calls, r.Failed)
	p95 := r.Overhead.quantile(0.95)
	return []budgetVerdict{
		{streams, got, r.Open >= concurrentStreams && r.Done == r.Calls && r.Failed == 0},
		{overhead, ms(p95) + " ms", len(r.Overhead) > 0 && p95 <= firstByteOverheadP95},
	}
}

// hotBudget judges one hot-account row: the settlement tail, and that it was measured under the load it claims.
func hotBudget(workers int, r loadRow, found bool) budgetVerdict {
	want := hotSettleP95[workers]
	budget := fmt.Sprintf("hot account, %d workers: settlement tail p95 <= %s with at most %d%% refused", workers, want, maxRefusedPercent)
	if !found || len(r.Settle) == 0 {
		return budgetVerdict{budget, "no row", false}
	}
	p95 := r.Settle.quantile(0.95)
	got := fmt.Sprintf("%s ms, %d of %d calls refused", ms(p95), r.Refused, r.Calls)
	return budgetVerdict{budget, got, p95 <= want && r.Refused*100 <= r.Calls*maxRefusedPercent}
}

func TestCheckBudgets(t *testing.T) {
	lat := func(n ...int) latencies {
		var l latencies
		for _, v := range n {
			l = append(l, time.Duration(v)*time.Millisecond)
		}
		return l
	}
	type in struct {
		overhead, settle100, settle400 latencies
		done                           int
		open                           int64
		refused400                     int
	}
	ok := in{lat(5, 29), lat(100, 286), lat(443), 5000, 5000, 0}
	rows := func(c in) []loadRow {
		return []loadRow{
			{Scenario: "1. 5000 concurrent streams", Calls: 5000, Done: c.done, Open: c.open, Overhead: c.overhead},
			{Scenario: "4. one account, 100 workers making 1 s calls", Calls: 1000, Settle: c.settle100},
			{Scenario: "4. one account, 400 workers making 1 s calls", Calls: 4000, Refused: c.refused400, Settle: c.settle400},
		}
	}
	both := map[string]bool{"1_streams": true, "4_hot_account": true}
	for _, c := range []struct {
		name string
		rows []loadRow
		ran  map[string]bool
		fail int // how many verdicts fail
	}{
		{"all within", rows(ok), both, 0},
		{"overhead over", rows(in{lat(5, 31), lat(100), lat(100), 5000, 5000, 0}), both, 1},
		{"a stream short", rows(in{lat(5), lat(100), lat(100), 4999, 5000, 0}), both, 1},
		{"never 5000 open at once", rows(in{lat(5), lat(100), lat(100), 5000, 4900, 0}), both, 1},
		{"hot account over", rows(in{lat(5), lat(287), lat(444), 5000, 5000, 0}), both, 2},
		{"hot account mostly refused", rows(in{lat(5), lat(100), lat(100), 5000, 5000, 3000}), both, 1},
		{"only scenario 1 selected", rows(ok)[:1], map[string]bool{"1_streams": true}, 0},
		{"selected but no rows", nil, both, 4},
		{"nothing selected", nil, nil, 0},
	} {
		if fail := failedBudgets(t, c.name, c.rows, c.ran); fail != c.fail {
			t.Errorf("%s: %d budgets fail, want %d", c.name, fail, c.fail)
		}
	}
}

// failedBudgets counts the verdicts that fail, and checks that each one's line says what its flag does.
func failedBudgets(t *testing.T, name string, rows []loadRow, ran map[string]bool) int {
	t.Helper()
	fail := 0
	for _, v := range checkBudgets(rows, ran) {
		if !v.Pass {
			fail++
		}
		if got := strings.HasPrefix(v.String(), "PASS"); got != v.Pass {
			t.Errorf("%s: line %q does not say %v", name, v, v.Pass)
		}
	}
	return fail
}
