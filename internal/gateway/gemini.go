package gateway

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"axiom/internal/platform/httpserver"
	"axiom/internal/protocol"
)

// The Gemini API's own paths, for the Gemini SDKs and Gemini CLI: generateContent, streamGenerateContent with alt=sse,
// and countTokens. A call runs as the Chat call protocol.GeminiToChat makes of it, routed, admitted and billed as any
// other, and its answer, refusals included, is rewritten into Gemini's at the edge (docs/domains/gateway.md「路径与格式」).

// geminiInbound is what a Gemini path says that its body does not: the model, whether to stream, and, once the body is
// read, what the reply must show.
type geminiInbound struct {
	model  string
	stream bool
	count  bool // countTokens, whose body may wrap the request it counts
	opts   protocol.GeminiOptions
	w      *geminiWriter // the answer's conversion, which knows what of it reached the client
}

// geminiMethods are the methods served, and whether each streams.
var geminiMethods = map[string]bool{"generateContent": false, "streamGenerateContent": true}

func (h *Handler) geminiRoutes() {
	h.mux.HandleFunc("POST /v1beta/models/{action...}", h.gemini)
}

// gemini serves POST /v1beta/models/{model}:{method}. The key may come as Google's clients send it, in x-goog-api-key
// or the key query parameter, as well as a bearer token.
func (h *Handler) gemini(w http.ResponseWriter, r *http.Request) {
	in := &geminiInbound{}
	gw := &geminiWriter{ResponseWriter: w, out: w, in: in, mem: h.Memory, writeFor: h.Limits.cfg.WriteTimeout}
	in.w = gw
	defer gw.release()
	defer h.finishGemini(r.Context(), gw)
	geminiKey(r)
	action := r.PathValue("action")
	at := strings.LastIndexByte(action, ':')
	if at <= 0 {
		writeRefusal(gw, protocol.Chat, errNotFound)
		return
	}
	in.model, action = action[:at], action[at+1:]
	if action == "countTokens" {
		in.count = true
		h.geminiCount(gw, r, in)
		return
	}
	stream, ok := geminiMethods[action]
	if !ok {
		writeRefusal(gw, protocol.Chat, errNotFound)
		return
	}
	if stream && r.URL.Query().Get("alt") != "sse" {
		writeRefusal(gw, protocol.Chat, invalid("streamGenerateContent is served as server-sent events: add alt=sse to the query."))
		return
	}
	in.stream = stream
	release, ok := h.ipSlot(gw, r, protocol.Chat)
	if !ok {
		return
	}
	defer release()
	c, err := h.acceptAs(gw, r, protocol.Chat, false, in)
	if err != nil {
		h.fail(gw, r, protocol.Chat, err)
		return
	}
	h.Run(gw, r, c)
}

// finishGemini writes a whole answer in Gemini's shape once the call path is done with it.
func (h *Handler) finishGemini(ctx context.Context, gw *geminiWriter) {
	if err := gw.finish(); err != nil { // the client may be gone; nothing more can be told
		h.Logger.DebugContext(ctx, "a Gemini answer was not written whole", "request_id", httpserver.RequestID(ctx), "err", err)
	}
}

// geminiKey moves a key given Google's way into the bearer header the call path reads, and takes it out of the query.
func geminiKey(r *http.Request) {
	if r.Header.Get("Authorization") != "" || r.Header.Get("X-Api-Key") != "" {
		return
	}
	key := r.Header.Get("X-Goog-Api-Key")
	if q := r.URL.Query(); key == "" && q.Has("key") {
		key = q.Get("key")
		q.Del("key")
		r.URL.RawQuery = q.Encode()
	}
	if key != "" {
		r.Header.Set("Authorization", "Bearer "+key)
	}
}

// geminiBody is the Chat request a Gemini call's body converts to, its memory held with the call's.
func (h *Handler) geminiBody(c *Call, body []byte) ([]byte, error) {
	in := c.gemini
	var err error
	if in.count {
		if body, err = protocol.GeminiCountRequest(body); err != nil {
			return nil, invalid(strings.TrimPrefix(err.Error(), protocol.ErrInvalid.Error()+": "))
		}
	}
	chat, opts, err := protocol.GeminiToChat(body, in.model, in.stream)
	if err != nil {
		return nil, invalid(strings.TrimPrefix(err.Error(), protocol.ErrInvalid.Error()+": "))
	}
	if !h.Memory.Charge(int64(cap(chat))) {
		return nil, ErrOverloaded
	}
	c.hold(func() { h.Memory.Refund(int64(cap(chat))) })
	in.opts = opts
	return chat, nil
}

// geminiCount answers countTokens: {"totalTokens": n}, counted as count_tokens counts.
func (h *Handler) geminiCount(w http.ResponseWriter, r *http.Request, in *geminiInbound) {
	release, ok := h.ipSlot(w, r, protocol.Chat)
	if !ok {
		return
	}
	defer release()
	n, err := h.countAs(w, r, protocol.Chat, in)
	if err != nil {
		h.fail(w, r, protocol.Chat, err)
		return
	}
	if gw, ok := w.(*geminiWriter); ok {
		w = gw.ResponseWriter // the count is Gemini's already
	}
	writeJSON(w, map[string]any{"totalTokens": n})
}

// geminiWork is how many times the size of a whole Chat reply its conversion takes: the reply read, the answer made
// of it, and its call arguments copied once more.
const geminiWork = 3

// geminiWriter rewrites the Chat answer the call path writes into Gemini's: an event stream event by event, and a whole
// body, a refusal's included, once the handler returns. Only a Gemini path pays for the second reading.
//
// Invariant: the node's memory budget bounds what the writer holds. It draws from mem (drawn) the capacity of pending
// and the arguments of unfinished calls (protocol.GeminiReply) past the allowance a relay's buffers have, and what a
// whole reply's conversion needs, geminiWork times its size, and the end of a stream, which the call draws before it
// records that the reply was delivered (reserve, reserveTail), so a reply is never settled as delivered and then
// refused; a step the writer refuses is not progress the call is charged for. Running out is the gateway's failure:
// a stream ends with an error event, or an error status before its headers went, and a reply is answered 503, and the
// call is charged only for what reached the client. release, which the handler defers, gives all of it back.
type geminiWriter struct {
	http.ResponseWriter
	out       io.Writer // the client's body, which a stream's converted events go to
	in        *geminiInbound
	reply     *protocol.GeminiReply
	writeFor  time.Duration
	status    int
	stream    bool
	committed bool   // the response's headers have gone: a stream's first converted event, or a whole reply's status
	converted bool   // the body that follows is Gemini's already (whole)
	over      bool   // a whole body did not fit in pending: it is dropped, and finish answers as busy
	pending   []byte // a stream's bytes short of a whole event, or the whole body
	mem       *protocol.Memory
	drawn     int64 // of mem: what the capacity of pending, or the room reserved, needs past the free allowance
}

// ensure draws what holding n bytes needs past the free allowance, and reports false when the budget has not got it.
func (g *geminiWriter) ensure(n int64) bool {
	need := n - protocol.BaseMemory
	if need <= g.drawn {
		return true
	}
	if !g.mem.Charge(need - g.drawn) {
		return false
	}
	g.drawn = need
	return true
}

// reserve draws the room the conversion of a reply of held bytes needs, before the call records it as delivered.
func (g *geminiWriter) reserve(held int64) bool { return g.ensure(geminiWork * held) }

// reserveTail draws the room the end of a stream, bound bytes at most, needs in pending: the relay's buffers, which
// hold the end, bound it.
func (g *geminiWriter) reserveTail(bound int64) bool {
	need := int64(len(g.pending)) + bound
	if have := int64(cap(g.pending)); need > have {
		return g.ensure(max(need, 2*have))
	}
	return true
}

// release gives back everything the writer holds of the node's budget.
func (g *geminiWriter) release() {
	g.pending = nil
	g.mem.Refund(g.drawn)
	g.drawn = 0
	if g.reply != nil {
		g.reply.Release()
	}
}

// Unwrap lets the call path's ResponseController reach the connection's deadlines.
func (g *geminiWriter) Unwrap() http.ResponseWriter { return g.ResponseWriter }

// WriteHeader takes the status of the answer. A stream's headers go with its first converted event, so that a stream
// that cannot be held before then is still answered with an error status; a converted body's go now.
func (g *geminiWriter) WriteHeader(status int) {
	if g.committed {
		return
	}
	g.status = status
	g.stream = strings.HasPrefix(g.Header().Get("Content-Type"), "text/event-stream")
	g.Header().Del("Content-Length")
	g.pending = g.pending[:0]
	if g.converted {
		g.committed = true
		g.ResponseWriter.WriteHeader(status)
	}
}

func (g *geminiWriter) Write(p []byte) (int, error) {
	if g.converted {
		return g.ResponseWriter.Write(p)
	}
	if g.status == 0 {
		g.WriteHeader(http.StatusOK)
	}
	if !g.hold(p) {
		if g.stream {
			return 0, protocol.ErrMemory
		}
		g.over = true
		return len(p), nil // the whole body is dropped; finish tells the client
	}
	if !g.stream {
		return len(p), nil
	}
	return len(p), g.drain()
}

// hold appends p to pending, drawing the capacity it grows by before it is made. It reports false, holding nothing,
// when the budget has not got it.
func (g *geminiWriter) hold(p []byte) bool {
	if need := len(g.pending) + len(p); need > cap(g.pending) {
		next := max(need, 2*cap(g.pending))
		if !g.ensure(int64(next)) {
			return false
		}
		g.pending = append(make([]byte, 0, next), g.pending...)
	}
	g.pending = append(g.pending, p...)
	return true
}

// FlushError flushes what a stream has converted, or a converted body; a body not yet converted waits for finish.
func (g *geminiWriter) FlushError() error {
	if !g.stream && !g.converted {
		return nil
	}
	g.committed = true
	return http.NewResponseController(g.ResponseWriter).Flush()
}

func (g *geminiWriter) replyOf() *protocol.GeminiReply {
	if g.reply == nil {
		g.reply = protocol.NewGeminiReply(g.in.opts, g.mem)
	}
	return g.reply
}

// delivered reports whether a stream's conversion gave the client any content; the caller holds the session's write
// lock, under which the conversion runs.
func (g *geminiWriter) delivered() bool { return g.reply != nil && g.reply.Delivered() }

// drain converts the whole events received: a comment, the keep-alive, goes as it is; data becomes Gemini's. What is
// left moves down to the front, so the buffer is reused and its capacity, which is what is charged, stays what it was.
func (g *geminiWriter) drain() error {
	done := 0
	defer func() { g.pending = g.pending[:copy(g.pending, g.pending[done:])] }()
	for {
		end := bytes.Index(g.pending[done:], []byte("\n\n"))
		if end < 0 {
			return nil
		}
		event := g.pending[done : done+end]
		done += end + 2
		if err := g.event(event); err != nil {
			return err
		}
	}
}

// event writes one Chat event as Gemini's.
func (g *geminiWriter) event(event []byte) error {
	var data []byte
	for line := range bytes.SplitSeq(event, []byte("\n")) {
		switch {
		case bytes.HasPrefix(line, []byte(":")):
			g.committed = true
			if _, err := g.out.Write(append(bytes.Clone(line), "\n\n"...)); err != nil {
				return err
			}
		case bytes.HasPrefix(line, []byte("data:")):
			data = append(data, bytes.TrimPrefix(bytes.TrimPrefix(line, []byte("data:")), []byte(" "))...)
		}
	}
	if data == nil {
		return nil
	}
	out, err := g.replyOf().Event(data)
	if err != nil || out == nil {
		return err
	}
	g.committed = true
	_, err = g.out.Write(out)
	return err
}

// convert is a whole Chat body in Gemini's shape and the status to answer it at, which is the node being busy when the
// conversion has no room: a call that reserved it first never gets here without.
func (g *geminiWriter) convert(status int, body []byte) (int, []byte) {
	if !g.ensure(geminiWork * int64(len(body))) {
		return ErrOverloaded.Status, geminiBusy()
	}
	converted, out, err := g.replyOf().Body(status, body)
	if err != nil {
		return status, protocol.GeminiErrorBody(status, body)
	}
	return converted, out
}

func geminiBusy() []byte {
	return protocol.GeminiErrorBody(ErrOverloaded.Status, []byte(`{"error":{"message":"`+messages[ErrOverloaded.Code]+`"}}`))
}

// whole converts a whole Chat body the call path is about to answer with, without holding a second copy of it in
// pending: what is written after it is Gemini's already.
func (g *geminiWriter) whole(status int, body []byte) (int, []byte) {
	g.converted = true
	g.Header().Set("Cache-Control", "no-store")
	return g.convert(status, body)
}

// finish writes a whole body in Gemini's shape, now that the call path has written all of it, within one write's
// deadline: the call path's last one may have passed while it wrote into the buffer.
func (g *geminiWriter) finish() error {
	if g.stream || g.converted || g.status == 0 {
		return nil
	}
	status, body := ErrOverloaded.Status, geminiBusy()
	if !g.over {
		status, body = g.convert(g.status, g.pending)
	}
	err := http.NewResponseController(g.ResponseWriter).SetWriteDeadline(time.Now().Add(g.writeFor))
	if err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	g.Header().Set("Content-Type", "application/json")
	g.Header().Set("Cache-Control", "no-store")
	g.committed = true
	g.ResponseWriter.WriteHeader(status)
	writeBody(g.ResponseWriter, body)
	return nil
}
