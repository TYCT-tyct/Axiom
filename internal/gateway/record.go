package gateway

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"uuid"

	"axiom/internal/accounts"
	"axiom/internal/billing"
	"axiom/internal/catalog"
	"axiom/internal/observability"
	"axiom/internal/platform"
	"axiom/internal/platform/pg"
	"axiom/internal/protocol"
	"axiom/internal/routing"
)

// try is what the call log needs of an attempt that the settlement does not carry: the route entry it bound, when it
// began, when its first content came (zero when none did) and why it failed (empty when it did not). The two run in
// step with session.ends, one entry each in the order the attempts were made.
type try struct {
	entry      routing.Entry
	started    time.Time
	firstToken time.Time
	errorKind  string
	egress     string // the receipt's (suppliers.AttemptReceipt.Egress), once its supplier request ended
}

// cancelled is the error kind of an attempt the client's leaving ended: what the read saw after that is not the
// endpoint's failure. A call the client left has no error kind; its finish reason says so.
const cancelled = "cancelled"

// panicked is the error kind of a call whose run panicked: the client got no ending, and the call was not a success.
const panicked = "internal_error"

// failAttempt keeps why the attempt failed for the call log: kind, a supplier's cause or the error type the read failed
// with, unless the client had left by then (docs/domains/observability.md「写入时记全」).
func (s *session) failAttempt(a *attempt, kind string) {
	if s.isGone() {
		kind = cancelled
	}
	s.tries[a.i].errorKind = kind
}

// callError is the error kind of the call that ended with e: the error type the client is answered with, or ends its
// stream with, and none when the upstream ended normally, a whole reply answered, or the client had left.
func (s *session) callError(e ended) string {
	if e.done || e.reply != nil || s.isGone() {
		return ""
	}
	return e.err.Type.String()
}

// trail is a finished call as the call log takes it: the call, its attempts, when it began and in which currency it was
// priced. A settlement that is written in the background keeps this rather than the session, whose response writer and
// buffers belong to a request that is over.
type trail struct {
	call      *Call
	tries     []try
	at        time.Time // the call's single start, which the reservation also wrote
	start     time.Time
	currency  platform.Currency
	clientApp string
	app       appAttribution
	cacheHit  bool
	endUser   observability.EndUserHash
	sessionID string
	errorKind string
}

// trail is the call as the log takes it once it ended with errorKind (callError).
func (s *session) trail(errorKind string) trail {
	at := s.c.At
	if at.IsZero() {
		at = s.start
	}
	return trail{
		call: s.c, tries: s.tries, at: at, start: s.start, currency: s.currency,
		clientApp: clientAppOf(s.req.Header), app: attributionOf(s.req.Header), cacheHit: s.cacheHit,
		endUser: s.x.endUser(s.c), sessionID: namedSession(s.c, s.req.Header), errorKind: errorKind,
	}
}

// endUser is the keyed hash of the end user the request names, zero when it names none. The account is part of what is
// hashed, so one identifier in two accounts is two end users, and the key is derived from the identity secret for this
// use alone: the log's hash is not the value sent upstream in place of the identifier.
func (x *Executor) endUser(c *Call) observability.EndUserHash {
	if c.Request.EndUser == "" {
		return observability.EndUserHash{}
	}
	return observability.HashEndUser(x.endUserKey, uuid.UUID(c.caller.AccountID()), c.Request.EndUser)
}

// maxSessionID is the width of the call log's session column (migration 00001); the request may name up to 256
// characters, so a longer one is cut.
const maxSessionID = 128

// sessionHeaders are the headers a client names its session in, in the order the log prefers them: OpenRouter's, then
// the ones Claude Code and Codex send with every request of a session.
var sessionHeaders = [...]string{"X-Session-Id", "X-Claude-Code-Session-Id", "Session_id"}

// namedSession is the session the client named: OpenRouter's session_id for grouping requests, the body's ahead of the
// headers. The identities routing falls back on without one (a prompt cache key, Anthropic's metadata.user_id) are not
// a session the client named, so they are not recorded as one.
func namedSession(c *Call, h http.Header) string {
	id := c.Request.SessionID
	for _, name := range sessionHeaders {
		if strings.TrimSpace(id) != "" {
			break
		}
		id = h.Get(name)
	}
	return headerText(id, maxSessionID)
}

// classOf is the call's request class: what kind of call it was, by the endpoint it came to. The three conversation
// formats are three classes, so a record can be turned back into the request that made it (the console's copy-cURL).
func classOf(c *Call) string {
	switch {
	case c.Compact:
		return "compact"
	case c.Request.Format == protocol.Messages:
		return "messages"
	case c.Request.Format == protocol.Responses:
		return "responses"
	case c.Request.Format == protocol.Embeddings:
		return "embeddings"
	case c.Request.Format == protocol.Rerank:
		return "rerank"
	case c.Request.Format == protocol.Completions:
		return "completions"
	}
	return "chat"
}

// consentOf is the agreement versions a record names: each legal document the account's owner had accepted when the
// call was admitted, as kind:locale:version, or none when the owner had accepted none (docs/domains/observability.md
// 「写入时记全」). It records consent, not permission: training stays not allowed whatever was accepted.
func consentOf(c accounts.Consent) string {
	var parts []string
	for _, d := range []accounts.DocumentVersion{c.Terms, c.Privacy} {
		if d.Version != 0 {
			parts = append(parts, d.Kind+":"+d.Locale+":"+strconv.Itoa(d.Version))
		}
	}
	if len(parts) == 0 {
		return noConsent
	}
	return strings.Join(parts, ",")
}

// clientAppOf is the client application the request's User-Agent names: Claude Code, Codex, or none (empty). It is
// read when the request arrives, because the log cannot be told later (docs/domains/observability.md「记什么」).
func clientAppOf(h http.Header) string {
	agent := strings.ToLower(h.Get("User-Agent"))
	switch {
	case strings.Contains(agent, "claude-cli"), strings.Contains(agent, "claude code"), strings.Contains(agent, "claude-code"):
		return "claude-code"
	case strings.Contains(agent, "codex"):
		return "codex"
	}
	return ""
}

// appAttribution is the client's own name for the application it builds, from OpenRouter's app-attribution headers
// (https://openrouter.ai/docs/app-attribution, read 2026-10-29): the URL that identifies the application, its display
// name, and the marketplace categories it claims. They are recorded for the account's own analytics and never forwarded
// upstream (headers.go). A header is the client's word, but it is bounded and cleaned here because it goes into a
// column: a value that does not fit or is not text must not make the call log refuse the whole record.
type appAttribution struct{ referer, title, categories string }

// The widths of the call log's attribution columns (migration 00010). A longer header is cut, not stored.
const (
	maxAppReferer    = 2048
	maxAppTitle      = 200
	maxAppCategories = 64
)

// attributionOf reads the three app-attribution headers. HTTP-Referer names the application and is OpenRouter's
// primary identifier; X-OpenRouter-Title is its display name, which clients also send as X-Title, the older name;
// X-OpenRouter-Categories is a comma-separated list of marketplace categories, at most two of up to 30 characters.
func attributionOf(h http.Header) appAttribution {
	title := h.Get("X-Openrouter-Title")
	if strings.TrimSpace(title) == "" {
		title = h.Get("X-Title")
	}
	return appAttribution{
		referer:    refererOf(h.Get("Http-Referer")),
		title:      headerText(title, maxAppTitle),
		categories: categoriesOf(h.Get("X-Openrouter-Categories")),
	}
}

// refererOf keeps the part of HTTP-Referer that names the application: a URL's scheme, host and path, without the
// userinfo, query or fragment, which can carry credentials and OAuth codes. A value that is not an absolute URL is
// kept as it was cleaned and truncated; there is no URL to take apart.
func refererOf(s string) string {
	s = cleanHeader(s)
	u, err := url.Parse(s)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return headerText(s, maxAppReferer)
	}
	if u.User == nil && u.RawQuery == "" && u.Fragment == "" && u.RawFragment == "" {
		return headerText(s, maxAppReferer)
	}
	u.User, u.RawQuery, u.Fragment, u.RawFragment, u.ForceQuery = nil, "", "", "", false
	return headerText(u.String(), maxAppReferer)
}

// headerText is one header value as the log keeps it: valid UTF-8, no control characters, trimmed, and no longer than n
// runes. The cut falls on a rune boundary, so the stored text is still valid. A clean value is returned as it came,
// without allocating: this runs on the call path.
func headerText(s string, n int) string {
	return strings.TrimSpace(truncate(cleanHeader(s), n))
}

// cleanHeader makes a header value safe to keep, without bounding its length: valid UTF-8, no control characters, and
// no surrounding whitespace.
func cleanHeader(s string) string {
	s = strings.ToValidUTF8(s, "\uFFFD") // a header's bytes are not checked to be text by every client
	if strings.IndexFunc(s, unicode.IsControl) >= 0 {
		s = strings.Map(func(r rune) rune {
			if unicode.IsControl(r) {
				return ' '
			}
			return r
		}, s)
	}
	return strings.TrimSpace(s)
}

// truncate cuts s to n runes on a rune boundary.
func truncate(s string, n int) string {
	runes := 0
	for i := range s {
		if runes == n {
			return s[:i]
		}
		runes++
	}
	return s
}

// categoriesOf keeps the categories in the shape OpenRouter accepts, in its spelling: lowercase names of letters, digits
// and single hyphens, at most 30 characters each, the first two of the list, as a request may claim two. A name outside
// OpenRouter's recognised list is kept as the client claimed it rather than guessed at.
func categoriesOf(s string) string {
	var kept []string
	for c := range strings.SplitSeq(s, ",") {
		if len(kept) == 2 {
			break
		}
		if c = strings.ToLower(strings.TrimSpace(c)); validCategory(c) && !slices.Contains(kept, c) {
			kept = append(kept, c)
		}
	}
	return strings.Join(kept, ",")
}

// validCategory is a marketplace category's spelling: lowercase letters and digits, separated by single hyphens.
func validCategory(c string) bool {
	if c == "" || len(c) > 30 || c[0] == '-' || c[len(c)-1] == '-' || strings.Contains(c, "--") {
		return false
	}
	for _, r := range c {
		if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '-' {
			return false
		}
	}
	return true
}

// log writes the call into the call log. The record's amounts are the settlement's, so a record written before its
// settlement is pending: it says so and carries none, and the settled record of the same call, written with the same
// end once the settlement commits, replaces it (docs/domains/observability.md「写入路径」). The gateway reserved the
// record's room before admitting the call, so Commit makes the record durable on the node before the ending is
// written; a failure here is a bug or a dead disk, and the recorder refuses every further call until an operator fixes
// it.
func (x *Executor) log(ctx context.Context, t trail, o billing.Outcome, f billing.Final, pending bool, end time.Time) {
	if x.Records == nil {
		return
	}
	route, err := t.call.Plan.Record.JSON()
	if err != nil {
		x.Logger.ErrorContext(ctx, "a call's route could not be recorded", "request_id", t.call.ID.String(), "err", err)
	}
	if pending {
		f = billing.Final{} // a failed settlement's Final may be a try's whose transaction did not commit
	}
	rec := recordOf(t, route, o, f, end)
	rec.BillingPending = pending
	rec.Plugins = pluginPrices(t.call, f, pending)
	switch {
	case t.call.record != nil:
		err = t.call.record.Commit(rec)
	case !pending:
		// A call run without the handler, as the executor's tests do: it has no admission reservation, so the record
		// takes its own room, and no slot to park a pending record in. Production always goes through the handler and
		// the slot.
		err = x.Records.Enqueue(rec)
	}
	if err != nil {
		x.Logger.ErrorContext(ctx, "a call's record could not be kept", "request_id", t.call.ID.String(), "err", err)
	}
}

// pluginPrices is the call's plugin runs with what the call was charged for each. The settlement reports the per-use
// items' sale price as one sum, so a successful run is given it only when it is the call's one successful run and the
// billed per-use items are exactly the ones it added (addToolUsage): an item the upstream ran itself, or a second
// plugin, would be mixed into the sum. A failed run was charged nothing; a settlement not written yet is unknown.
func pluginPrices(c *Call, f billing.Final, pending bool) []observability.PluginRun {
	if len(c.plugins) == 0 {
		return nil
	}
	runs := slices.Clone(c.plugins)
	succeeded := -1
	for i, r := range runs {
		runs[i].PriceNano = -1
		if !r.OK {
			runs[i].PriceNano = 0
			continue
		}
		if succeeded >= 0 {
			return runs // two runs share the one sum
		}
		succeeded = i
	}
	if succeeded < 0 || pending || !billedAlone(f, addedBy(c, runs[succeeded])) {
		return runs
	}
	runs[succeeded].PriceNano = 0
	if f.ServerToolCost != nil {
		runs[succeeded].PriceNano = f.ServerToolCost.CeilAmount()
	}
	return runs
}

// addedBy is the per-use items a successful run added to the call's bill (addToolUsage).
func addedBy(c *Call, r observability.PluginRun) (added [catalog.NumItems]int64) {
	switch {
	case r.Plugin == observability.PluginWeb:
		added[catalog.ItemWebSearch] = r.Uses
	case c.Request.FileBilling:
		added[catalog.ItemFileParse] = c.Request.FilePages
	default:
		added[catalog.ItemWebSearch] = c.Request.FileParses
	}
	return added
}

// billedAlone reports whether the settlement billed exactly the added per-use items and no other.
func billedAlone(f billing.Final, added [catalog.NumItems]int64) bool {
	for it := range catalog.NumItems {
		if !billing.ServerToolItems.Has(it) {
			continue
		}
		var billed int64
		for _, seg := range f.Segments {
			billed += seg.Usage.Count(it)
		}
		if billed != added[it] {
			return false
		}
	}
	return true
}

// noConsent is the agreement version of a record whose account owner had accepted no legal document: the call log
// refuses a record without one, and "none" says so instead of naming a version nobody agreed to.
const noConsent = "none"

// recordOf is the call log's record of one call: the request, the route it took, its attempts, and what the ledger
// charged it. What the gateway has no source for is left empty, which the log reads as unknown, rather than guessed:
// the client's subagent identifier, which no format carries, and the language of the request.
func recordOf(t trail, route []byte, o billing.Outcome, f billing.Final, end time.Time) observability.CallRecord {
	c := t.call
	rec := observability.CallRecord{
		ID: c.ID, At: t.at,
		Site: uuid.UUID(c.site.ID), Account: uuid.UUID(c.caller.AccountID()),
		Workspace: uuid.UUID(c.caller.WorkspaceID()), Key: uuid.UUID(c.caller.KeyID()), IP: c.ip,
		EndUser: t.endUser, SessionID: t.sessionID,
		UsedTools: c.Request.Needs.Has(protocol.Tools), HasImage: c.Request.Images > 0, HasFile: c.Request.Documents > 0,
		Model: c.Request.Model, PresetSlug: c.presetSlug, ClientApp: t.clientApp,
		AppReferer: t.app.referer, AppTitle: t.app.title, AppCategories: t.app.categories,
		Class: classOf(c), ConsentVersion: consentOf(c.Admission.Consent()), ErrorKind: t.errorKind,
		// The cost is what the attempts cost us, whether or not the user paid it.
		Amounts: amountsOf(f), CostNano: costOf(o), Currency: t.currency,
		Latency:  end.Sub(t.at),
		Route:    route,
		Streamed: c.Request.Stream,
		CacheHit: t.cacheHit,
	}
	rec.Attempts = attemptsOf(o, t.tries)
	if n := len(rec.Attempts); n > 0 {
		rec.FinishReason = finishOf(o.Attempts[n-1])
	}
	rec.FirstToken = firstTokenOf(t, o)
	return rec
}

// firstTokenOf is how long after the request arrived the first content came of the attempt that answered it, the same
// start the latency counts from: the first of
// a loop's samplings that did, which closeLoop marks with the loop's result. Zero when no attempt answered with content,
// and for a whole reply passed through, which has no first token before its end.
func firstTokenOf(t trail, o billing.Outcome) time.Duration {
	for i, a := range o.Attempts {
		if i >= len(t.tries) {
			break
		}
		if ft := t.tries[i].firstToken; !ft.IsZero() && (a.Result == billing.Committed || a.Result == billing.Aggregated) {
			return ft.Sub(t.at)
		}
	}
	return 0
}

// amountsOf is what the settlement charged, as the call log keeps it. The charge is what the floor let the user pay.
// Free is the waiver rules' verdict and nothing else: a model priced at zero, or a charge the balance's floor cut to
// nothing, is not a free call.
func amountsOf(f billing.Final) observability.Amounts {
	a := observability.Amounts{
		Usage: usageOf(f), ServiceTier: tierOf(f), PriceNano: f.Charged.CeilAmount(), Free: f.Waived,
		PhysicalInput: physicalInputOf(f),
	}
	if f.PriceVersion != nil {
		a.PriceVersion = f.PriceVersion.String()
	}
	return a
}

// LedgerAmounts is the call log's Ledger (observability.Config.Ledger): the Amounts of the settled calls among ids, read
// from billing in the call log writer's transaction and converted as the call path converts its own Final, so a pending
// record the writer completes is stored as its settled record would have been.
func LedgerAmounts(charges *billing.ChargeReader) observability.Ledger {
	return func(ctx context.Context, tx pg.Tx, ids []uuid.UUID) (map[uuid.UUID]observability.Amounts, error) {
		finals, err := charges.SettledFinals(ctx, tx, ids)
		if err != nil {
			return nil, err
		}
		out := make(map[uuid.UUID]observability.Amounts, len(finals))
		for id, f := range finals {
			out[id] = amountsOf(f)
		}
		return out, nil
	}
}

// physicalInputOf is the prompt total the upstream reported, added over the billed samplings; nil when none reported
// one. It is not the sum of input items, which cache reads and writes may overlap.
func physicalInputOf(f billing.Final) *int64 {
	if len(f.Segments) == 0 {
		return nil
	}
	var total int64
	for _, seg := range f.Segments {
		n, ok := seg.Usage.PhysicalInput()
		if !ok {
			return nil // one sampling's total is unknown, so their sum is not the prompt total
		}
		total += n
	}
	return &total
}

// usageOf is the usage the settlement charged: the samplings of the attempt that was billed, added up.
func usageOf(f billing.Final) map[catalog.Item]int64 {
	counts := make(map[catalog.Item]int64)
	for _, seg := range f.Segments {
		for it := range catalog.NumItems {
			counts[it] += seg.Usage.Count(it)
		}
	}
	return counts
}

// tierOf is the service tier the billed attempt was served at.
func tierOf(f billing.Final) catalog.ServiceTier {
	if len(f.Segments) == 0 {
		return catalog.ServiceTierStandard
	}
	return f.Segments[0].Usage.ServiceTier()
}

// costOf is what the attempts cost the platform, in billionths of a credit: billing's own figure, which the waivers do
// not change.
func costOf(o billing.Outcome) (n int64) {
	for _, a := range o.Attempts {
		n += a.Cost
	}
	return n
}

// attemptsOf is the call's attempts as the log keeps them, from the settlement's results and the entries they bound.
// The source class is the one frozen into the entry when the plan was made: a rule change reclassifies the endpoint for
// later plans, but this attempt still says where it actually went.
func attemptsOf(o billing.Outcome, tries []try) []observability.AttemptRecord {
	out := make([]observability.AttemptRecord, 0, len(o.Attempts))
	for i, a := range o.Attempts {
		if i >= len(tries) {
			break // a settlement can name no more attempts than were made; the log says what it has
		}
		t := tries[i]
		if t.errorKind == "" && a.Finish == billing.FinishCancelled {
			t.errorKind = cancelled // the client left before the attempt ended, though nothing failed on its side
		}
		class := t.entry.Class
		rec := observability.AttemptRecord{
			Seq:      platform.AttemptSeq(a.Seq), //nolint:gosec // G115: at most platform.MaxAttemptSeq
			Endpoint: uuid.UUID(t.entry.Endpoint), Supplier: uuid.UUID(t.entry.Supplier),
			SourceClass: string(class), Egress: t.egress, Outcome: outcomeOf(a), ErrorKind: t.errorKind,
			StartedAt: t.started, FinishedAt: a.FinishedAt,
		}
		if !t.firstToken.IsZero() {
			rec.FirstToken = t.firstToken.Sub(t.started)
		}
		out = append(out, rec)
	}
	return out
}

// outcomeOf is how an attempt ended, as the log keeps it: whether content reached the client, and whether the supplier
// may have run the request anyway.
func outcomeOf(a billing.AttemptResult) observability.AttemptOutcome {
	switch a.Result {
	case billing.Committed, billing.Aggregated:
		return observability.AttemptCommitted
	case billing.Unknown:
		return observability.AttemptUnknown
	case billing.FailedBeforeCommit, billing.NotExecuted:
		return observability.AttemptFailed
	}
	return observability.AttemptUnknown // a result this build does not know is not taken for a success
}

// finishOf is the settlement's finish reason by the log's name.
func finishOf(a billing.AttemptResult) string {
	switch a.Finish {
	case billing.FinishStop:
		return "stop"
	case billing.FinishToolUse:
		return "tool_use"
	case billing.FinishLength:
		return "length"
	case billing.FinishRefusal:
		return "refusal"
	case billing.FinishError:
		return "error"
	case billing.FinishTruncated:
		return "truncated"
	case billing.FinishTimeout:
		return "timeout"
	case billing.FinishCancelled:
		return "cancelled"
	case billing.FinishNone:
	}
	return "" // none reported: the upstream said nothing, or the call ended before an answer
}
