package gateway

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"axiom/internal/billing"
	"axiom/internal/quality"
	"axiom/internal/routing"
	"axiom/internal/suppliers"
)

// answersAfter is when line 1 begins answering in these tests; line 2 answers at once.
const answersAfter = 10 * time.Second

// failoverCase is one account setting as routing plans it: two lines with failover on, one with it off, and the
// account's timeout on the plan; and what the call then does.
type failoverCase struct {
	name    string
	lines   int
	timeout time.Duration
	status  int
	sends   [2]int // to line 1 and line 2
	elapsed time.Duration
	answers time.Duration // when line 1 begins answering; answersAfter when zero
}

// TestTheAccountsFailoverTimeout: the account's timeout bounds how long an attempt waits for its upstream to begin
// answering. With failover on a line that is too slow is given up for the next; with it off the call ends with a 408
// that says so. A line that answers within the timeout, or a plan with none, is served as before. Nothing is charged as
// delivered for the line given up, and the cut is not the endpoint's failure (docs/domains/routing.md「账户的失败换线路」).
func TestTheAccountsFailoverTimeout(t *testing.T) {
	t.Parallel()
	for _, tc := range []failoverCase{
		{"on, no timeout", 2, 0, http.StatusOK, [2]int{1, 0}, answersAfter, 0},
		{"on, 8 s", 2, 8 * time.Second, http.StatusOK, [2]int{1, 1}, 8 * time.Second, 0},
		{"on, 15 s", 2, 15 * time.Second, http.StatusOK, [2]int{1, 0}, answersAfter, 0},
		{"off, no timeout", 1, 0, http.StatusOK, [2]int{1, 0}, answersAfter, 0},
		{"off, 5 s", 1, 5 * time.Second, http.StatusRequestTimeout, [2]int{1, 0}, 5 * time.Second, 0},
		{"off, 15 s", 1, 15 * time.Second, http.StatusOK, [2]int{1, 0}, answersAfter, 0},
		// The platform's own wait, set as the account's: the cut is still the account's, not the endpoint's.
		{"off, 60 s", 1, time.Minute, http.StatusRequestTimeout, [2]int{1, 0}, time.Minute, 2 * time.Minute},
	} {
		health := quality.New(nil)
		run(t, func(t *testing.T, ctx context.Context) { tc.check(t, ctx, health) })
		if got := health.MeasuredFor(suppliers.Routable{ID: uuidOf(ep(1))}, time.Now()).Health; got < 1 {
			t.Errorf("%s: line 1's health is %v", tc.name, got)
		}
	}
}

// check runs the call and checks which lines were tried, what the client got and what the ledger was told.
func (tc failoverCase) check(t *testing.T, ctx context.Context, health *quality.Monitor) {
	t.Helper()
	h := newHarness(t, ctx, options{entries: tc.lines, health: health, mutate: func(c *Call) { c.Plan.HeaderWait = tc.timeout }})
	h.up.eps[uuidOf(ep(1))].script = []scripted{late(cmp.Or(tc.answers, answersAfter), whole(h))}
	sends := func() [2]int { return [2]int{h.up.endpoint(1).sends} }
	if tc.lines == 2 {
		h.up.eps[uuidOf(ep(2))].script = []scripted{whole(h)}
		sends = func() [2]int { return [2]int{h.up.endpoint(1).sends, h.up.endpoint(2).sends} }
	}
	h.run()
	if h.w.status != tc.status || sends() != tc.sends || h.elapsed() != tc.elapsed {
		t.Fatalf("%s: status %d, sends %v, after %v\n%s", tc.name, h.w.status, sends(), h.elapsed(), h.w.body())
	}
	attempts := h.ended().outcome.Attempts
	for i, a := range attempts {
		answered := tc.status == http.StatusOK && i == len(attempts)-1
		if (a.Result == billing.Committed) != answered {
			t.Errorf("%s: attempt %d settled as %d", tc.name, i, a.Result)
		}
	}
	said := fmt.Sprintf("within %d seconds", int(tc.timeout/time.Second))
	if tc.status == http.StatusRequestTimeout && (!strings.Contains(h.w.body(), said) || !strings.Contains(h.w.body(), `"timeout"`)) {
		t.Errorf("%s: answered\n%s", tc.name, h.w.body())
	}
}

// TestACutStaysFreeWhenTheClientLeaves: the client leaving after the account's timeout cut the attempt does not make
// the cut a cancel, which is charged by estimate: the attempt ended unanswered first, so no model usage is charged (I1).
func TestACutStaysFreeWhenTheClientLeaves(t *testing.T) {
	t.Parallel()
	run(t, func(t *testing.T, ctx context.Context) {
		h := newHarness(t, ctx, options{mutate: func(c *Call) { c.Plan.HeaderWait = 5 * time.Second }})
		h.up.eps[uuidOf(ep(1))].script = []scripted{func(ctx context.Context) (*http.Response, *suppliers.Failure) {
			<-ctx.Done() // the account's wait ran out
			h.client()   // and the client leaves before the gateway decides on the failure
			return nil, failing(routing.ScopeEndpoint, false, suppliers.Failure{Cause: suppliers.Transport{}})
		}}
		h.run()
		a := h.ended().outcome.Attempts[0]
		if a.Finish == billing.FinishCancelled || a.Result == billing.Committed {
			t.Errorf("the cut attempt settled as %+v", a)
		}
	})
}

// TestThePlatformsWaitStillCounts is the control of the health check above: the gateway's own wait for the headers
// running out is the endpoint's failure, so the account's timeout being left out of health is a decision, not the
// harness failing to observe.
func TestThePlatformsWaitStillCounts(t *testing.T) {
	t.Parallel()
	health := quality.New(nil)
	run(t, func(t *testing.T, ctx context.Context) {
		h := newHarness(t, ctx, options{entries: 2, health: health})
		h.up.eps[uuidOf(ep(1))].script = []scripted{late(10*time.Minute, whole(h))}
		h.up.eps[uuidOf(ep(2))].script = []scripted{whole(h)}
		h.run()
		if h.w.status != http.StatusOK || h.elapsed() != h.cfg.HeaderWait {
			t.Fatalf("status %d after %v", h.w.status, h.elapsed())
		}
	})
	if got := health.MeasuredFor(suppliers.Routable{ID: uuidOf(ep(1))}, time.Now()).Health; got >= 1 {
		t.Errorf("line 1's health is %v after the platform's wait ran out", got)
	}
}
