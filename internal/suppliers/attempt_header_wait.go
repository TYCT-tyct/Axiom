package suppliers

import (
	"context"
	"errors"
	"net/http"
	"time"

	"axiom/internal/suppliers/internal/adapter"
)

// headerWait bounds the wait for the response headers by wait, when it is set: the context it returns is cancelled
// when wait runs out, and waited, called once the headers came or the request failed, stops the timer and reports
// whether the wait is what ended the request. A wait that ran out as the headers came counts: the body it cancelled
// cannot be read.
// The context is never cancelled after the headers, so it bounds no body read; it ends with the attempt's own.
func (s *Service) headerWait(ctx context.Context, wait time.Duration) (context.Context, func() bool) {
	if wait <= 0 {
		return ctx, func() bool { return false }
	}
	ctx, cancel := context.WithCancelCause(ctx)
	fired := make(chan struct{})
	timer := s.afterFunc(wait, func() {
		cancel(errHeaderWait)
		close(fired)
	})
	// The wait ran out only if its cancel was the request's first: a caller that cancelled before it (the client gone)
	// keeps that cause, and its attempt is the cancel's, not the wait's.
	return ctx, func() bool {
		if timer.Stop() {
			return false
		}
		<-fired
		return errors.Is(context.Cause(ctx), errHeaderWait)
	}
}

// stopper is a timer as headerWait uses it.
type stopper interface{ Stop() bool }

func realAfterFunc(d time.Duration, f func()) stopper { return time.AfterFunc(d, f) }

// closeUnread closes an answer that nothing will read more of; whether the close worked changes no decision.
func closeUnread(resp *http.Response) {
	_ = resp.Body.Close() //nolint:errcheck // nothing more to learn
}

// waitedFailure is the caller's header wait run out: the endpoint's Transport, so the call moves on, marked Waited so
// that nothing shared counts it. An answer that came as the wait ran out is closed unread.
func waitedFailure(resp *http.Response, wrote bool) *Failure {
	if resp != nil {
		closeUnread(resp)
	}
	f := &Failure{Scope: adapter.ScopeEndpoint, Cause: adapter.Transport{}, Waited: true}
	if !wrote {
		f.Executed = adapter.NotExecuted
	}
	return f
}

// errHeaderWait is why headerWait cancels a request.
var errHeaderWait = errors.New("suppliers: no response headers within the caller's wait")
