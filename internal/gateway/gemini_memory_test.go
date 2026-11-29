package gateway

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"axiom/internal/billing"
	"axiom/internal/protocol"
	"axiom/internal/suppliers"
)

// geminiWriterOver is a Gemini writer over a node budget of size bytes, answering as the call path does: a stream's
// headers say it is one.
func geminiWriterOver(size int64, stream bool) (*geminiWriter, *httptest.ResponseRecorder, *protocol.Memory) {
	rec := httptest.NewRecorder()
	mem := protocol.NewMemory(size)
	g := &geminiWriter{ResponseWriter: rec, out: rec, in: &geminiInbound{}, mem: mem, writeFor: time.Second}
	if stream {
		g.Header().Set("Content-Type", "text/event-stream")
	}
	g.WriteHeader(http.StatusOK)
	return g, rec, mem
}

// held is whether any of the budget is charged: a budget with all of it back can be drawn whole.
func held(m *protocol.Memory, size int64) bool {
	if m.Charge(size) {
		m.Refund(size)
		return false
	}
	return true
}

// chatChunk is a Chat stream event whose delta is delta and which finishes with finish ("null" for none).
func chatChunk(delta, finish string) string {
	return fmt.Sprintf(`data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":%s,"finish_reason":%s}]}`+"\n\n", delta, finish)
}

// textChunk is an event of size bytes of text.
func textChunk(size int) string {
	return chatChunk(fmt.Sprintf(`{"content":%q}`, strings.Repeat("x", size)), "null")
}

const (
	geminiBudget = 8 << 10
	bigEvent     = 2 * protocol.BaseMemory // past what a writer holds without drawing
)

// What the writer keeps of a stream between writes is drawn from the node's budget past the free allowance, and given
// back with release.
func TestGeminiWriterChargesWhatItHolds(t *testing.T) {
	t.Parallel()
	g, rec, mem := geminiWriterOver(1<<20, true)
	event := textChunk(bigEvent)
	half := len(event) / 2
	if _, err := g.Write([]byte(event[:half])); err != nil || !held(mem, 1<<20) {
		t.Fatalf("half a big event is not charged (err %v)", err)
	}
	if _, err := g.Write([]byte(event[half:] + "data: [DONE]\n\n")); err != nil || !strings.Contains(rec.Body.String(), `"text":"xxx`) {
		t.Fatalf("the event was not converted (err %v)", err)
	}
	g.release()
	if held(mem, 1<<20) {
		t.Error("a released writer still holds the budget")
	}
}

// A stream that does not fit fails its write with the node's memory being out, which the call path answers as the
// gateway's failure, and holds nothing.
func TestGeminiWriterRefusesAStreamThatDoesNotFit(t *testing.T) {
	t.Parallel()
	g, _, mem := geminiWriterOver(geminiBudget, true)
	if _, err := g.Write([]byte(textChunk(bigEvent))); !errors.Is(err, protocol.ErrMemory) {
		t.Fatalf("write error %v", err)
	}
	g.release()
	if held(mem, geminiBudget) {
		t.Error("a refused stream still holds the budget")
	}
}

// A whole body that does not fit is answered 503, and holds nothing.
func TestGeminiWriterRefusesABodyThatDoesNotFit(t *testing.T) {
	t.Parallel()
	g, rec, mem := geminiWriterOver(geminiBudget, false)
	if _, err := g.Write([]byte(textChunk(bigEvent))); err != nil {
		t.Fatal(err)
	}
	if err := g.finish(); err != nil {
		t.Fatal(err)
	}
	g.release()
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), `"code":503`) {
		t.Errorf("a body that did not fit was answered %d: %s", rec.Code, rec.Body)
	}
	if held(mem, geminiBudget) {
		t.Error("a refused body still holds the budget")
	}
}

// A stream of many events through a writer reuses its buffer.
func TestGeminiWriterBufferIsReused(t *testing.T) {
	t.Parallel()
	g, _, _ := geminiWriterOver(1<<20, true)
	event := textChunk(100)
	if _, err := g.Write([]byte(event)); err != nil {
		t.Fatal(err)
	}
	once := cap(g.pending)
	for range 100 {
		if _, err := g.Write([]byte(event)); err != nil {
			t.Fatal(err)
		}
	}
	if cap(g.pending) != once || len(g.pending) != 0 {
		t.Errorf("100 events later the buffer is %d bytes (%d pending), it was %d after the first", cap(g.pending), len(g.pending), once)
	}
}

// callOver is a Gemini call to a Chat endpoint that answers with events, over a writer whose budget is size bytes:
// every Chat answer here is converted by it. The node's own budget is the harness's and plentiful.
func callOver(t *testing.T, ctx context.Context, size int64, stream bool, events ...string) (*harness, *protocol.Memory) {
	t.Helper()
	h := newHarness(t, ctx, options{client: protocol.Chat, stream: &stream})
	h.up.eps[uuidOf(ep(1))].script = []scripted{func(context.Context) (*http.Response, *suppliers.Failure) {
		return serve(beat{data: strings.Join(events, "") + "data: [DONE]\n\n"})(ctx)
	}}
	mem := protocol.NewMemory(size)
	in := &geminiInbound{stream: stream}
	gw := &geminiWriter{ResponseWriter: h.w, out: h.w, in: in, mem: mem, writeFor: time.Second}
	in.w, h.call.gemini = gw, in
	done := make(chan struct{})
	go func() {
		defer close(done)
		h.exec.Run(gw, h.req, h.call)
		gw.finish() //nolint:errcheck,gosec // as the handler's, which cannot tell a client that has gone
		gw.release()
	}()
	<-done
	h.check()
	return h, mem
}

// Running out of the node's budget while a Gemini client's answer is converted is the gateway's failure: the client is
// told with an error (a status before its stream began, an error event after), never a 200 with nothing or a reply
// settled as delivered and then refused, and the call is charged only for what reached the client.
func TestGeminiAnswerOutOfMemoryIsTheGatewaysFailure(t *testing.T) {
	t.Parallel()
	usage := `data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}` + "\n\n"
	call := func(args string) string {
		return chatChunk(fmt.Sprintf(`{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"f","arguments":%q}}]}`, args), "null")
	}
	for _, c := range []struct {
		name    string
		budget  int64
		stream  bool
		events  []string
		status  int
		want    []string
		settled billing.Result
		maxOut  int64 // the output tokens the call may be charged for, when it is the text the client was given alone
	}{
		{
			"a stream whose first event does not fit", 1, true,
			[]string{textChunk(bigEvent), usage},
			http.StatusServiceUnavailable,
			[]string{`"code":503`, `"status":"UNAVAILABLE"`},
			billing.FailedBeforeCommit, 0,
		},
		{
			"a stream that has given text and then an event that does not fit", 1, true,
			[]string{textChunk(10), textChunk(bigEvent), usage},
			http.StatusOK,
			[]string{`"text":"xxxxxxxxxx"`, `"code":503`},
			billing.Committed, 10,
		},
		{
			"a stream that has given all its text and cannot be given its end", bigEvent - protocol.BaseMemory + 4096, true,
			[]string{textChunk(bigEvent), chatChunk(`{}`, `"stop"`), usage},
			http.StatusOK,
			[]string{`"text":"xxx`, `"code":503`},
			billing.Committed, 0,
		},
		{
			"a stream whose call arguments pass the budget", 1 << 10, true,
			[]string{call(strings.Repeat("a", 600)), call(strings.Repeat("a", 600)), usage},
			http.StatusOK,
			[]string{`"code":503`},
			billing.FailedBeforeCommit, 0,
		},
		{
			"a whole reply the conversion has no room for", 1 << 10, false,
			[]string{textChunk(bigEvent), chatChunk(`{}`, `"stop"`), usage},
			http.StatusServiceUnavailable,
			[]string{`"code":503`},
			billing.FailedBeforeCommit, 0,
		},
		{
			"a whole reply the conversion has room for", 4 << 20, false,
			[]string{textChunk(bigEvent), chatChunk(`{}`, `"stop"`), usage},
			http.StatusOK,
			[]string{`"text":"xxx`, `"finishReason":"STOP"`},
			billing.Aggregated, 0,
		},
	} {
		run(t, func(t *testing.T, ctx context.Context) {
			h, mem := callOver(t, ctx, c.budget, c.stream, c.events...)
			checkGeminiFailure(t, c.name, h, c.status, c.settled, c.want, c.maxOut)
			if held(mem, c.budget) {
				t.Errorf("%s: the writer's budget is not given back", c.name)
			}
		})
	}
}

// checkGeminiFailure: the client was answered with status and told what it must, and the call settled as settled.
func checkGeminiFailure(t *testing.T, name string, h *harness, status int, settled billing.Result, want []string, maxOut int64) {
	t.Helper()
	attempts := h.ended().outcome.Attempts
	if got := attempts[len(attempts)-1].Result; got != settled {
		t.Errorf("%s: settled as %v, want %v", name, got, settled)
	}
	if out := attempts[len(attempts)-1].Segments; maxOut > 0 && out[len(out)-1].Usage.OutputTotal() > maxOut {
		t.Errorf("%s: charged %d output tokens, more than the %d the client was given", name, out[len(out)-1].Usage.OutputTotal(), maxOut)
	}
	body := h.w.body()
	if h.w.status != status {
		t.Errorf("%s: status %d, want %d: %.300s", name, h.w.status, status, body)
	}
	for _, w := range want {
		if !strings.Contains(body, w) {
			t.Errorf("%s: the client was told %.300s, which lacks %s", name, body, w)
		}
	}
}
