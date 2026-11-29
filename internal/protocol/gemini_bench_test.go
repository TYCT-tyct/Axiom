package protocol_test

import (
	"fmt"
	"strings"
	"testing"

	"axiom/internal/protocol"
)

const geminiChunk = `{"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":%s,"finish_reason":%s}]}`

const geminiUsageChunk = `{"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}`

// geminiEnd is how a Chat stream ends after its finish: the usage chunk and [DONE], which release what the reply held
// back for the final event.
func geminiEnd(events [][]byte) [][]byte {
	return append(events, []byte(geminiUsageChunk), []byte("[DONE]"))
}

// geminiCallEvents is a Chat stream of one call, named in the first chunk, whose arguments are one JSON object whose
// string comes in n pieces of size bytes, then its finish and end.
func geminiCallEvents(n, size int) [][]byte {
	const first = `{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"f","arguments":%q}}]}`
	const later = `{"tool_calls":[{"index":0,"function":{"arguments":%q}}]}`
	piece := strings.Repeat("a", size)
	var events [][]byte
	for i := range n {
		args, shape := piece, later
		if i == 0 {
			args, shape = `{"a":"`+piece, first
		}
		events = append(events, fmt.Appendf(nil, geminiChunk, fmt.Sprintf(shape, args), "null"))
	}
	events = append(events, fmt.Appendf(nil, geminiChunk, fmt.Sprintf(later, `"}`), "null"), fmt.Appendf(nil, geminiChunk, `{}`, `"tool_calls"`))
	return geminiEnd(events)
}

// geminiTextEvents is a Chat stream of n pieces of size bytes of text, then its finish and end.
func geminiTextEvents(n, size int) [][]byte {
	piece := fmt.Appendf(nil, geminiChunk, fmt.Sprintf(`{"content":%q}`, strings.Repeat("x", size)), "null")
	var events [][]byte
	for range n {
		events = append(events, piece)
	}
	return geminiEnd(append(events, fmt.Appendf(nil, geminiChunk, `{}`, `"stop"`)))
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

func benchGeminiStream(b *testing.B, events [][]byte, size int) {
	b.ReportAllocs()
	b.SetBytes(int64(size))
	for b.Loop() {
		reply := protocol.NewGeminiReply(protocol.GeminiOptions{})
		for _, e := range events {
			if _, err := reply.Event(e); err != nil {
				b.Fatal(err)
			}
		}
	}
}

func benchGeminiWhole(b *testing.B, size int) {
	whole := fmt.Appendf(nil, `{"id":"c1","object":"chat.completion","created":1,"model":"m","choices":[{"index":0,"message":{"role":"assistant","content":%q},"finish_reason":"stop"}],`+
		`"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}`, strings.Repeat("x", size))
	b.ReportAllocs()
	b.SetBytes(int64(len(whole)))
	for b.Loop() {
		if _, _, err := protocol.NewGeminiReply(protocol.GeminiOptions{}).Body(200, whole); err != nil {
			b.Fatal(err)
		}
	}
}
