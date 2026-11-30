package gateway

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"axiom/internal/billing"
	"axiom/internal/quality"
	"axiom/internal/suppliers"
)

// TestTheAccountsFailoverTimeout: the account's timeout bounds how long an attempt waits for its upstream to begin
// answering. With failover on (two lines in the plan) a line that is too slow is given up for the next; with it off
// (one line, as routing plans it) the call ends with a 408 that says so. A line that answers within the timeout, or a
// plan with none, is served as before. Nothing is charged for the line given up, and the cut is not the endpoint's
// failure (docs/domains/routing.md「账户的失败换线路」).
func TestTheAccountsFailoverTimeout(t *testing.T) {
	t.Parallel()
	const answersAfter = 10 * time.Second // line 1 begins answering then; line 2 at once
	cases := []struct {
		name    string
		lines   int // 2 with failover on, 1 with it off
		timeout time.Duration
		status  int
		sends   [2]int // to line 1 and line 2
		elapsed time.Duration
		counted bool // the cut counts against line 1's health
	}{
		{"on, no timeout", 2, 0, http.StatusOK, [2]int{1, 0}, answersAfter, false},
		{"on, 8 s", 2, 8 * time.Second, http.StatusOK, [2]int{1, 1}, 8 * time.Second, false},
		{"on, 15 s", 2, 15 * time.Second, http.StatusOK, [2]int{1, 0}, answersAfter, false},
		{"off, no timeout", 1, 0, http.StatusOK, [2]int{1, 0}, answersAfter, false},
		{"off, 5 s", 1, 5 * time.Second, http.StatusRequestTimeout, [2]int{1, 0}, 5 * time.Second, false},
		{"off, 15 s", 1, 15 * time.Second, http.StatusOK, [2]int{1, 0}, answersAfter, false},
	}
	for _, tc := range cases {
		health := quality.New(nil)
		run(t, func(t *testing.T, ctx context.Context) {
			h := newHarness(t, ctx, options{entries: tc.lines, health: health, mutate: func(c *Call) { c.Plan.HeaderWait = tc.timeout }})
			h.up.eps[uuidOf(ep(1))].script = []scripted{late(answersAfter, whole(h))}
			if tc.lines == 2 {
				h.up.eps[uuidOf(ep(2))].script = []scripted{whole(h)}
			}
			h.run()
			sends := [2]int{h.up.endpoint(1).sends}
			if tc.lines == 2 {
				sends[1] = h.up.endpoint(2).sends
			}
			if h.w.status != tc.status || sends != tc.sends || h.elapsed() != tc.elapsed {
				t.Fatalf("%s: status %d, sends %v, after %v\n%s", tc.name, h.w.status, sends, h.elapsed(), h.w.body())
			}
			attempts := h.ended().outcome.Attempts
			last := attempts[len(attempts)-1]
			if tc.status == http.StatusOK && last.Result != billing.Committed {
				t.Errorf("%s: the answering attempt settled as %d", tc.name, last.Result)
			}
			for _, a := range attempts[:len(attempts)-1] {
				if a.Result == billing.Committed {
					t.Errorf("%s: a line given up was charged as delivered", tc.name)
				}
			}
			if tc.status == http.StatusRequestTimeout {
				if last.Result == billing.Committed || !strings.Contains(h.w.body(), "within 5 seconds") || !strings.Contains(h.w.body(), `"timeout"`) {
					t.Errorf("%s: settled %d, answered\n%s", tc.name, last.Result, h.w.body())
				}
			}
		})
		if got := health.MeasuredFor(suppliers.Routable{ID: uuidOf(ep(1))}, time.Now()).Health; (got < 1) != tc.counted {
			t.Errorf("%s: line 1's health is %v", tc.name, got)
		}
	}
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
