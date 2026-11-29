package protocol_test

import (
	"errors"
	"fmt"
	"strings"
	"testing"

	"axiom/internal/protocol"
)

const geminiChunk = `{"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":%s,"finish_reason":%s}]}`

// geminiCallEvents is a Chat stream of one call whose arguments come in n pieces of size bytes, then its finish.
func geminiCallEvents(n, size int) [][]byte {
	piece := fmt.Sprintf(`{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"f","arguments":%q}}]}`, strings.Repeat("a", size))
	var events [][]byte
	for range n {
		events = append(events, fmt.Appendf(nil, geminiChunk, piece, "null"))
	}
	return append(events, fmt.Appendf(nil, geminiChunk, `{}`, `"tool_calls"`))
}

// feed gives the reply the events up to the first error.
func feed(reply *protocol.GeminiReply, events [][]byte) error {
	for _, e := range events {
		if _, err := reply.Event(e); err != nil {
			return err
		}
	}
	return nil
}

// drawn is whether the budget has something of it charged: a budget with all of it back can be drawn whole.
func drawn(m *protocol.Memory, size int64) bool {
	if m.Charge(size) {
		m.Refund(size)
		return false
	}
	return true
}

const geminiBudget = 64 << 10

// The arguments of a call a stream has not finished are charged while held, and given back when the call goes out whole.
func TestGeminiReplyChargesHeldCalls(t *testing.T) {
	t.Parallel()
	mem := protocol.NewMemory(geminiBudget)
	reply := protocol.NewGeminiReply(protocol.GeminiOptions{}, mem)
	events := geminiCallEvents(4, 1<<10)
	if err := feed(reply, events[:4]); err != nil || !drawn(mem, geminiBudget) {
		t.Fatalf("held arguments are not charged (err %v)", err)
	}
	if err := feed(reply, events[4:]); err != nil || drawn(mem, geminiBudget) {
		t.Errorf("the call went out whole and its arguments are still charged (err %v)", err)
	}
}

// Arguments that pass the budget end the reply with ErrMemory rather than growing without bound, and Release, which is
// safe twice, gives back what was held.
func TestGeminiReplyRefusesCallsPastTheBudget(t *testing.T) {
	t.Parallel()
	mem := protocol.NewMemory(geminiBudget)
	reply := protocol.NewGeminiReply(protocol.GeminiOptions{}, mem)
	if err := feed(reply, geminiCallEvents(80, 1<<10)); !errors.Is(err, protocol.ErrMemory) {
		t.Fatalf("80 KiB of arguments held against %d bytes: %v, want ErrMemory", geminiBudget, err)
	}
	reply.Release()
	reply.Release()
	if drawn(mem, geminiBudget) {
		t.Error("a released reply still holds the budget")
	}
}

// BenchmarkGeminiReply writes a Chat answer of n pieces of size bytes as Gemini's, to a Gemini client: a stream of text,
// a stream whose call arguments are held until its finish, and the whole body.
func BenchmarkGeminiReply(b *testing.B) {
	for _, shape := range [][2]int{{16, 1 << 10}, {128, 1 << 10}, {16, 16 << 10}} {
		n, size := shape[0], shape[1]
		name := fmt.Sprintf("pieces=%d/size=%d", n, size)
		b.Run("text/"+name, func(b *testing.B) { benchGeminiStream(b, geminiTextEvents(n, size), n*size) })
		b.Run("call/"+name, func(b *testing.B) { benchGeminiStream(b, geminiCallEvents(n, size), n*size) })
		b.Run("whole/"+name, func(b *testing.B) { benchGeminiWhole(b, n*size) })
	}
}

func geminiTextEvents(n, size int) [][]byte {
	piece := fmt.Appendf(nil, geminiChunk, fmt.Sprintf(`{"content":%q}`, strings.Repeat("x", size)), "null")
	var events [][]byte
	for range n {
		events = append(events, piece)
	}
	return append(events, []byte(`{"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],`+
		`"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}`))
}

func benchGeminiStream(b *testing.B, events [][]byte, size int) {
	mem := protocol.NewMemory(1 << 30)
	b.ReportAllocs()
	b.SetBytes(int64(size))
	for b.Loop() {
		reply := protocol.NewGeminiReply(protocol.GeminiOptions{}, mem)
		if err := feed(reply, events); err != nil {
			b.Fatal(err)
		}
		reply.Release()
	}
}

func benchGeminiWhole(b *testing.B, size int) {
	mem := protocol.NewMemory(1 << 30)
	whole := fmt.Appendf(nil, `{"id":"c1","object":"chat.completion","created":1,"model":"m","choices":[{"index":0,"message":{"role":"assistant","content":%q},"finish_reason":"stop"}],`+
		`"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}`, strings.Repeat("x", size))
	b.ReportAllocs()
	b.SetBytes(int64(len(whole)))
	for b.Loop() {
		reply := protocol.NewGeminiReply(protocol.GeminiOptions{}, mem)
		if _, _, err := reply.Body(200, whole); err != nil {
			b.Fatal(err)
		}
		reply.Release()
	}
}
