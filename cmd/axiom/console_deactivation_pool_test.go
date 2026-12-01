package main

import (
	"net/http"
	"sync"
	"testing"
	"time"

	"axiom/internal/platform/pg"
)

// TestConcurrentDeactivationsFitThePool: more submits than the pool has connections, all of the same user, all finish:
// one deactivates, the rest find the user deactivated or the session gone. A deactivation holds one connection and the
// user's lock and never waits for a second, so the ones queued on the lock cannot starve the one holding it.
func TestConcurrentDeactivationsFitThePool(t *testing.T) {
	t.Parallel()
	f := newConsoleFixture(t)
	const submits = 6
	sessions := make([]session, submits)
	for i := range sessions {
		sessions[i] = f.owner()
	}
	f.gift(sessions[0], 1_000)
	small := f.commandLine
	db, err := pg.Open(t.Context(), f.database.App+"&pool_max_conns=4", pg.WithCompletionReserve(1))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	small.db = db
	node := startNode(small, f.clock)

	start := make(chan struct{})
	statuses := make([]int, submits)
	var wg sync.WaitGroup
	for i, s := range sessions {
		wg.Go(func() {
			<-start
			statuses[i] = node.do(http.MethodPost, "/account/deactivation", deactivationBody(ownerEmail, ownerPassword, "1000"), as(s)).Code
		})
	}
	done := make(chan struct{})
	go func() { wg.Wait(); close(done) }()
	close(start)
	select {
	case <-done:
	case <-time.After(time.Minute):
		t.Fatal("concurrent deactivations did not finish: they wait on each other's connections")
	}
	deactivated := 0
	for _, code := range statuses {
		switch code {
		case http.StatusNoContent:
			deactivated++
		case http.StatusUnauthorized, http.StatusForbidden:
		default:
			t.Errorf("a submit answered %d, want 204, 401 or 403 (all %v)", code, statuses)
		}
	}
	if deactivated != 1 {
		t.Errorf("%d submits deactivated, want 1 (%v)", deactivated, statuses)
	}
}
