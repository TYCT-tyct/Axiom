package gateway

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"axiom/internal/protocol"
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

const (
	geminiChatEvent = `data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"hello"},"finish_reason":null}]}` + "\n\n"
	geminiBudget    = 8 << 10
)

// What the writer keeps of a stream between writes, part of an event, is charged to the node's budget and given back
// with release.
func TestGeminiWriterChargesAHalfEvent(t *testing.T) {
	t.Parallel()
	g, rec, mem := geminiWriterOver(geminiBudget, true)
	half := len(geminiChatEvent) / 2
	if _, err := g.Write([]byte(geminiChatEvent[:half])); err != nil || !held(mem, geminiBudget) {
		t.Fatalf("half an event is not charged (err %v)", err)
	}
	if _, err := g.Write([]byte(geminiChatEvent[half:] + "data: [DONE]\n\n")); err != nil || !strings.Contains(rec.Body.String(), `"text":"hello"`) {
		t.Fatalf("the event was not converted (err %v): %s", err, rec.Body)
	}
	g.release()
	if held(mem, geminiBudget) {
		t.Error("a released writer still holds the budget")
	}
}

// A stream that does not fit fails its write as the node's memory being out, and holds nothing.
func TestGeminiWriterRefusesAStreamPastTheBudget(t *testing.T) {
	t.Parallel()
	g, _, mem := geminiWriterOver(geminiBudget, true)
	if _, err := g.Write([]byte(strings.Repeat("x", 2*geminiBudget))); !errors.Is(err, protocol.ErrMemory) {
		t.Fatalf("write error %v", err)
	}
	g.release()
	if held(mem, geminiBudget) {
		t.Error("a refused stream still holds the budget")
	}
}

// A whole body that does not fit is answered 503, as the node being busy, and holds nothing.
func TestGeminiWriterRefusesABodyPastTheBudget(t *testing.T) {
	t.Parallel()
	g, rec, mem := geminiWriterOver(geminiBudget, false)
	if _, err := g.Write([]byte(strings.Repeat("x", 2*geminiBudget))); err != nil {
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

// A stream of many events through a writer reuses its buffer, so what it holds is that of its largest event and not of
// the events it has passed on.
func TestGeminiWriterBufferIsReused(t *testing.T) {
	t.Parallel()
	g, _, mem := geminiWriterOver(1<<20, true)
	if _, err := g.Write([]byte(geminiChatEvent)); err != nil {
		t.Fatal(err)
	}
	once := g.heldBytes
	for range 100 {
		if _, err := g.Write([]byte(geminiChatEvent)); err != nil {
			t.Fatal(err)
		}
	}
	if g.heldBytes != once || len(g.pending) != 0 {
		t.Errorf("100 events later the writer holds %d bytes (%d pending), it held %d after the first", g.heldBytes, len(g.pending), once)
	}
	g.release()
	if held(mem, 1<<20) {
		t.Error("a released writer still holds the budget")
	}
}
