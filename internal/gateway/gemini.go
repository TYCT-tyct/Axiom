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

// geminiWriter rewrites the Chat answer the call path writes into Gemini's: an event stream event by event, and a
// whole body, a refusal's included, once the handler returns. Only a Gemini path pays for the second reading.
//
// Invariant: what the writer keeps between its calls is charged to mem: the capacity of pending (heldBytes), and the
// arguments of the calls the reply holds (protocol.GeminiReply). Both are given back by release, which the handler
// defers, so a call ends with none held. The working set of converting one event, or one whole body, is a small
// multiple of what is held and is not charged.
type geminiWriter struct {
	http.ResponseWriter
	out      io.Writer // the client's body, which a stream's converted events go to
	in       *geminiInbound
	reply    *protocol.GeminiReply
	writeFor time.Duration
	status   int
	stream   bool
	pending  []byte // a stream's bytes short of a whole event, or the whole body
	mem      *protocol.Memory
	// heldBytes is the capacity of pending charged to mem. over says pending passed the budget: the body is dropped
	// and finish answers as busy.
	heldBytes int64
	over      bool
}

// release gives back everything the writer holds of the node's budget.
func (g *geminiWriter) release() {
	g.pending = nil
	g.mem.Refund(g.heldBytes)
	g.heldBytes = 0
	if g.reply != nil {
		g.reply.Release()
	}
}

// Unwrap lets the call path's ResponseController reach the connection's deadlines.
func (g *geminiWriter) Unwrap() http.ResponseWriter { return g.ResponseWriter }

func (g *geminiWriter) WriteHeader(status int) {
	if g.status != 0 {
		return
	}
	g.status = status
	g.stream = strings.HasPrefix(g.Header().Get("Content-Type"), "text/event-stream")
	g.Header().Del("Content-Length")
	if g.stream {
		g.ResponseWriter.WriteHeader(status)
	}
}

func (g *geminiWriter) Write(p []byte) (int, error) {
	if g.status == 0 {
		g.WriteHeader(http.StatusOK)
	}
	if !g.hold(p) {
		if g.stream {
			return 0, protocol.ErrMemory
		}
		return len(p), nil // the whole body is dropped; finish tells the client
	}
	if !g.stream {
		return len(p), nil
	}
	return len(p), g.drain()
}

// hold appends p to pending, charging the capacity it grows by. It reports false, holding nothing, when the budget
// has not got it.
func (g *geminiWriter) hold(p []byte) bool {
	if g.over {
		return false
	}
	before := cap(g.pending)
	g.pending = append(g.pending, p...)
	grown := int64(cap(g.pending) - before)
	if grown > 0 && !g.mem.Charge(grown) {
		g.over = true
		g.release()
		return false
	}
	g.heldBytes += grown
	return true
}

// FlushError flushes what a stream has converted; a whole body waits for finish.
func (g *geminiWriter) FlushError() error {
	if !g.stream {
		return nil
	}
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
	_, err = g.out.Write(out)
	return err
}

// convert is the whole body in Gemini's shape and the status to answer it at: the node being busy when the body or the
// calls in it passed the budget.
func (g *geminiWriter) convert() (int, []byte) {
	busy := func() (int, []byte) {
		return ErrOverloaded.Status, protocol.GeminiErrorBody(ErrOverloaded.Status, []byte(`{"error":{"message":"`+messages[ErrOverloaded.Code]+`"}}`))
	}
	if g.over {
		return busy()
	}
	status, body, err := g.replyOf().Body(g.status, g.pending)
	switch {
	case errors.Is(err, protocol.ErrMemory):
		return busy()
	case err != nil:
		return g.status, protocol.GeminiErrorBody(g.status, g.pending)
	}
	return status, body
}

// finish writes a whole body in Gemini's shape, now that the call path has written all of it, within one write's
// deadline: the call path's last one may have passed while it wrote into the buffer.
func (g *geminiWriter) finish() error {
	if g.stream || g.status == 0 {
		return nil
	}
	status, body := g.convert()
	err := http.NewResponseController(g.ResponseWriter).SetWriteDeadline(time.Now().Add(g.writeFor))
	if err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	g.Header().Set("Content-Type", "application/json")
	g.Header().Set("Cache-Control", "no-store")
	g.ResponseWriter.WriteHeader(status)
	writeBody(g.ResponseWriter, body)
	return nil
}
