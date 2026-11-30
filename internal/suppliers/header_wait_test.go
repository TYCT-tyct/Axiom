package suppliers

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"axiom/internal/platform/pgtest"
	"axiom/internal/protocol"
	"axiom/internal/suppliers/internal/adapter"
)

// handTimer is a header wait the test fires itself: started when the wait begins, stopped when the call stops it.
type handTimer struct {
	mu               sync.Mutex
	f                func()
	done             bool
	started, stopped chan struct{}
	// stopping and hold, when set, hold a Stop until the test lets it go, so that the test can fire the wait in
	// between, as a timer does that fires while the call stops it.
	stopping, hold chan struct{}
}

func newHandTimer() *handTimer {
	return &handTimer{started: make(chan struct{}), stopped: make(chan struct{})}
}

func (h *handTimer) after(_ time.Duration, f func()) stopper {
	h.mu.Lock()
	h.f = f
	h.mu.Unlock()
	close(h.started)
	return h
}

func (h *handTimer) Stop() bool {
	if h.hold != nil {
		close(h.stopping)
		<-h.hold
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	was := !h.done
	h.done = true
	close(h.stopped)
	return was
}

// fire runs the wait's end, unless the call stopped it first, as a timer does.
func (h *handTimer) fire() {
	h.mu.Lock()
	if h.done {
		h.mu.Unlock()
		return
	}
	h.done = true
	f := h.f
	h.mu.Unlock()
	f()
}

// within fails the test when ch is not closed in a generous time: a guard against a hang, not a wait for an event.
func within(t *testing.T, ch <-chan struct{}, what string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(10 * time.Second):
		t.Fatalf("%s did not happen", what)
	}
}

// TestTheHeaderWaitCoversTheHeadersAlone: the caller's wait for the response headers runs from the request's sending to
// its headers. An answer whose headers never come is a Waited failure at the endpoint's scope, which rests nothing; an
// answer whose headers came is classified by its status however long its error body takes, the wait stopped
// (docs/domains/routing.md「账户的失败换线路」).
func TestTheHeaderWaitCoversTheHeadersAlone(t *testing.T) {
	t.Parallel()
	w := newWorld(t, 4)
	release := make(chan struct{})
	t.Cleanup(func() { close(release) })
	server := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body) //nolint:errcheck // a test server
		if string(body) == "error" {
			rw.WriteHeader(http.StatusServiceUnavailable)
			rw.(http.Flusher).Flush()
		}
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(server.Close)
	w.pointAt(server.URL)
	cases := []struct {
		name string
		want *adapter.Failure // nil: any failure that is not Waited
	}{
		{"silent", &adapter.Failure{Scope: adapter.ScopeEndpoint, Cause: adapter.Transport{}, Waited: true}},
		{"error", &adapter.Failure{Scope: adapter.ScopeEndpoint, Cause: adapter.Unknown{Status: 503}}},
		// The caller cancelled first and the wait ran out as the call stopped it: the cancel ended the request.
		{"gone", nil},
	}
	for _, c := range cases {
		checkTimed(t, c.name, sendTimed(t, w, c.name, release), c.want)
		// Nothing rests: the credential is picked again at once.
		next, err := w.svc.Acquire(w.endpoint)
		if err != nil {
			t.Fatalf("%s: the credential rests after the caller's own wait: %v", c.name, err)
		}
		next.Done()
	}
}

// checkTimed compares a timed call's failure with want; nil wants any failure the wait did not end. Whether the request
// was all written when the wait ran out is the transport's race, and either way nothing is charged, so it is not
// compared.
func checkTimed(t *testing.T, name string, f, want *Failure) {
	t.Helper()
	switch {
	case want == nil && (f == nil || f.Waited):
		t.Errorf("%s: %+v, want a failure the wait did not end", name, f)
	case want != nil && f == nil:
		t.Errorf("%s: no failure, want %+v", name, want)
	case want != nil:
		w := *want
		w.Executed = f.Executed
		if *f != w {
			t.Errorf("%s: %+v, want %+v", name, f, w)
		}
	}
}

// sendTimed sends a call whose body names the server's case, with a header wait the test ends: a silent server's wait
// is fired once it began, an error's only after the headers stopped it, and then its held body is let go.
func sendTimed(t *testing.T, w *world, name string, release chan<- struct{}) *Failure {
	t.Helper()
	timer := newHandTimer()
	if name == "gone" {
		timer.stopping, timer.hold = make(chan struct{}), make(chan struct{})
	}
	w.svc.afterFunc = timer.after
	a, err := w.svc.Acquire(w.endpoint)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	defer a.Done()
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute) // egress wants a deadline; the wait is the test's
	defer cancel()
	got := make(chan *Failure, 1)
	go func() {
		resp, f := a.Send(ctx, Call{Format: protocol.Chat, Body: []byte(name), HeaderWait: time.Second})
		if resp != nil {
			_ = resp.Body.Close() //nolint:errcheck // only the outcome matters
		}
		got <- f
	}()
	within(t, timer.started, name+": the wait's start")
	if name == "gone" {
		cancel() // the client leaves first
		within(t, timer.stopping, "the call's stop of the wait")
		timer.fire() // the wait runs out as the call stops it
		close(timer.hold)
		return <-got
	}
	if name == "error" {
		within(t, timer.stopped, "the wait's stop at the headers") // before the body, which the server holds
	}
	timer.fire()
	if name == "error" {
		release <- struct{}{}
	}
	return <-got
}

// TestTheHeaderWaitStartsAfterSigning: a platform that must sign the call first (a token exchange) is not timed by the
// caller's wait while it signs, so a slow exchange cannot run the wait out and be taken for the credential's fault.
func TestTheHeaderWaitStartsAfterSigning(t *testing.T) {
	t.Parallel()
	w := newWorldWith(t, 4, fakeKind{}, slowSignKind{})
	if err := pgtest.Run(t.Context(), w.database.Superuser,
		"UPDATE suppliers.suppliers SET mode = 'cloud', kind = 'slowsign', balance_native = NULL WHERE id = '"+w.supplier.String()+"';"+
			"UPDATE suppliers.credentials SET region = 'eu-central-1', call_names = '{\"gpt\":\"eu.gpt-v1:0\"}' WHERE id = '"+w.credential.String()+"'"); err != nil {
		t.Fatal(err)
	}
	w.restart()
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	t.Cleanup(server.Close)
	w.pointAt(server.URL)
	timer := newHandTimer()
	w.svc.afterFunc = timer.after
	gate := slowSign{signing: make(chan struct{}), signed: make(chan struct{})}
	a, err := w.svc.Acquire(w.endpoint)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Done()
	ctx, cancel := context.WithTimeout(context.WithValue(t.Context(), slowSignKey{}, gate), time.Minute)
	defer cancel()
	got := make(chan *Failure, 1)
	go func() {
		resp, f := a.Send(ctx, Call{Format: protocol.Messages, Body: []byte(`{}`), HeaderWait: time.Second})
		if resp != nil {
			_ = resp.Body.Close() //nolint:errcheck // only the outcome matters
		}
		got <- f
	}()
	within(t, gate.signing, "signing")
	select {
	case <-timer.started:
		t.Fatal("the header wait started while the call was being signed")
	default:
	}
	close(gate.signed)
	if f := <-got; f != nil {
		t.Fatalf("a call signed slowly and answered: %+v", f)
	}
}

// slowSignKind is a cloud platform whose signing waits for the test: it says when it starts, and finishes when told.
type slowSignKind struct{ fakeKind }

func (slowSignKind) Kind() adapter.Kind        { return "slowsign" }
func (slowSignKind) Calls() adapter.CallQuirks { return slowSignQuirks{} }

type slowSignQuirks struct{ signedQuirks }

type (
	slowSign    struct{ signing, signed chan struct{} }
	slowSignKey struct{}
)

func (slowSignQuirks) Sign(ctx context.Context, _ adapter.Doer, c adapter.SignedCall) (*http.Request, *adapter.Failure) {
	gate := ctx.Value(slowSignKey{}).(slowSign) //nolint:forcetypeassert // the test always sets it
	close(gate.signing)
	<-gate.signed
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Origin+"/"+c.Region, bytes.NewReader(c.Body))
	if err != nil {
		return nil, &adapter.Failure{Executed: adapter.NotExecuted, Scope: adapter.ScopeRequest, Cause: adapter.BadRequest{}}
	}
	return req, nil
}
