package gateway

import (
	"bytes"
	"net/http"
	"strings"
	"sync"
	"time"
	"uuid"

	"axiom/internal/billing"
	"axiom/internal/catalog"
	"axiom/internal/platform"
	"axiom/internal/platform/jsonx"
	"axiom/internal/protocol"
	"axiom/internal/routing"
)

// The model list in OpenRouter's shape (docs/openrouter-parity.md §2): the models GET /v1/models lists, with the price
// the site sells each at and the limits, modalities and parameters its spec declares. It is the same list, so the two
// prefixes cannot disagree about which models a key may call; /v1 carries the same objects beside OpenAI's and
// Anthropic's members, under each name it lists a model by.

// orListPath is where the list is served and what its links point at.
const orListPath = "/api/v1/models"

// orMaxLimit is the most models one page may hold: the maximum of OpenRouter's limit parameter (OpenAPI `/models`).
const orMaxLimit = 1000

const orDefaultLimit = 500

// listOpenRouterModels answers GET /api/v1/models in OpenRouter's shape: every model this key may call that the routing
// snapshot serves, or every public one for a visitor without a key (publicView), with the price the site sells it at,
// filtered and paged by the query parameters Axiom keeps. The list is the one the last build published with the
// snapshot, so the request reads no price and no spec of its own. GET /api/v1/models/user is the key's alone.
func (h *Handler) listOpenRouterModels(w http.ResponseWriter, r *http.Request) {
	format := formatFor(r)
	release, ok := h.ipSlot(w, r, format)
	if !ok {
		return
	}
	defer release()
	see := h.readable
	if r.URL.Path != orListPath {
		see = h.visible
	}
	var q orQuery
	v, err := see(r)
	if err == nil {
		q, err = readORQuery(r)
	}
	if err == nil && v.hidePrices && q.byPrice() {
		err = invalid("This site shows its prices to members only: filtering or sorting by price needs an API key.")
	}
	if err != nil {
		h.fail(w, r, format, err)
		return
	}
	writeBody(w, v.listing.encode(v, q)) // no-store: a key's list is its own, and its prices are the site's
}

// retrieveOpenRouterModel answers GET /api/v1/models/{model} in OpenRouter's shape (spec `ModelResponse`): the object the
// list shows for the model the name resolves to, under the model's own id whichever of its names was asked for, because
// OpenRouter's shape has one id per model. A name the catalog does not know, a model nothing serves, one this key may not
// use, one its preset leaves no endpoint and one whose spec or price cannot fill the object are the same 404 the list
// leaves them out with.
func (h *Handler) retrieveOpenRouterModel(w http.ResponseWriter, r *http.Request) {
	format := formatFor(r)
	release, ok := h.ipSlot(w, r, format)
	if !ok {
		return
	}
	defer release()
	var entry *orModel
	v, err := h.readable(r)
	if err == nil {
		entry, err = v.listing.find(v, r.PathValue("model"))
	}
	if err == nil {
		if entry = v.listing.narrow(v, entry); entry == nil {
			err = errNoModel
		}
	}
	if err != nil {
		h.fail(w, r, format, err)
		return
	}
	// OpenRouter's answer for one model (spec `ModelResponse`): the object under data.
	writeBody(w, append(appendObject([]byte(`{"data":`), entry.body, entry.pricing, v.hidePrices), '}'))
}

// find resolves names against the published catalog, so an endpoint and its model detail describe the same build. It
// does not narrow the entry to the key's preset: the endpoints of a model are a public projection (narrow).
func (l *openRouterListing) find(v visibility, name string) (*orModel, error) {
	parsed, ref := parseModelName(name)
	if ref != nil {
		return nil, ref
	}
	if l.snap == nil {
		return nil, errNoModel
	}
	resolved, err := l.snap.ResolvePublic(parsed.base)
	if err != nil {
		return nil, err
	}
	if l.shows(v, resolved.Model) {
		for i := range l.models {
			if l.models[i].model == resolved.Model {
				if e := l.models[i].forAudience(v.audience); e != nil {
					return e, nil
				}
				return nil, errNoModel
			}
		}
	}
	return nil, errNoModel
}

// ModelList is the list in OpenRouter's shape that the handler serves: the one published with the routing snapshot it was
// built for. A build makes both from one reading of the catalog and the sale prices and publishes them together
// (RouteDeps.Publish), so the price a client reads is the price the snapshot routes at, and a build that fails publishes
// neither. Nothing else fills it, and nothing reads the database or the catalog to fill it.
type ModelList struct {
	// Publication excludes both readers and route planning until both pointers have changed.
	mu   sync.RWMutex
	last *openRouterListing
}

// NewModelList is the empty list a node's route builder fills and its handler serves: before the first build it holds no
// model, which is the truth — nothing is routed until a snapshot exists.
func NewModelList() *ModelList { return &ModelList{} }

// published is the last list a build published, or the empty one before the first.
func (m *ModelList) published() *openRouterListing {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.lastLocked()
}

func (m *ModelList) lastLocked() *openRouterListing {
	if m.last != nil {
		return m.last
	}
	return &openRouterListing{}
}

// plan cannot observe the interval between the route and list stores in Publish. The lock covers memory work only,
// never admission's database transaction or a list response's encoding.
func (m *ModelList) plan(router *routing.Router, in routing.Input) (routing.Plan, *routing.Wait, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return router.Plan(in)
}

// openRouterListing is the models of one build in OpenRouter's shape, encoded once per model: what a request pays is
// keeping the entries its key may see and its query keeps, and copying the page out. Its prices are the ones the routing
// snapshot built in the same build routes at.
type openRouterListing struct {
	snap   *catalog.Snapshot
	served map[catalog.ModelID]struct{} // the models the build gave an endpoint: a call to one has a route to take
	built  time.Time                    // when the build began; the snapshot of the same build carries it too
	models []orModel                    // in the snapshot's order
	index  map[catalog.ModelID]int      // where each model is in models
	// direct are the models served only in a direct format (embeddings, rerank): OpenRouter's object cannot describe
	// them, so they are on the models pages (ModelList.Public) and not in this list.
	direct []orModel
}

// shows says whether the model is in this list for this key: the build had a route for it and the key may call it. The
// answer is the build's, never the router's of the moment, so a route that appears or goes while a response is written
// cannot make its total, its page and its entries disagree.
func (l *openRouterListing) shows(v visibility, m catalog.ModelID) bool {
	_, served := l.served[m]
	return served && v.allows(m)
}

// newOpenRouterListing lists every model the catalog lists that the build serves and a rule prices, one entry each. A
// model without a sale price is left out for the reason routing leaves its endpoints out, and one whose spec does not
// declare its limits or whose price cannot fill prompt and completion is left out because OpenRouter's object cannot be
// written without them.
func newOpenRouterListing(snap *catalog.Snapshot, prices map[catalog.ModelID]billing.Sold,
	endpoints []routing.Endpoint,
) (*openRouterListing, error) {
	served, byModel := platformEndpoints(endpoints)
	l := &openRouterListing{snap: snap, served: served, index: make(map[catalog.ModelID]int, len(served))}
	for m := range snap.Models() {
		e, ok, err := l.modelOf(m, prices, byModel[m.ID])
		if err != nil {
			return nil, err
		}
		if ok {
			l.index[m.ID] = len(l.models)
			l.models = append(l.models, e)
		} else if e, ok := l.directOf(m, prices, byModel[m.ID]); ok {
			l.direct = append(l.direct, e)
		}
	}
	return l, nil
}

// platformEndpoints are the build's endpoints with no owner, the platform's, by model, and the set of models they
// serve: the list is made of those alone.
func platformEndpoints(endpoints []routing.Endpoint) (map[catalog.ModelID]struct{}, map[catalog.ModelID][]routing.Endpoint) {
	served := make(map[catalog.ModelID]struct{}, len(endpoints))
	byModel := make(map[catalog.ModelID][]routing.Endpoint)
	for _, e := range endpoints {
		if e.Owner != (routing.Owner{}) {
			continue
		}
		served[e.Model] = struct{}{}
		byModel[e.Model] = append(byModel[e.Model], e)
	}
	return served, byModel
}

// modelOf is the list's entry for one catalog model served by endpoints, ok false when the build serves it nowhere, no
// rule prices it, or its spec, public name or price cannot fill OpenRouter's object.
func (l *openRouterListing) modelOf(m catalog.Model, prices map[catalog.ModelID]billing.Sold, endpoints []routing.Endpoint) (orModel, bool, error) {
	serving, serves := m.Serving()
	sold, priced := prices[m.ID]
	if _, routed := l.served[m.ID]; !routed || !serves || !priced {
		return orModel{}, false, nil
	}
	id, ok := l.publicID(m)
	if !ok {
		return orModel{}, false, nil
	}
	servedIDs := make([]uuid.UUID, len(endpoints))
	for i, ep := range endpoints {
		servedIDs[i] = uuid.UUID(ep.ID)
	}
	pageEndpoints := publicEndpointsOf(endpoints)
	e, ok, err := newAudienceORModel(id, m, serving, sold, servedIDs)
	if err != nil || !ok {
		return orModel{}, false, err
	}
	if err := e.encodeResponses(l.snap, m, endpoints); err != nil {
		return orModel{}, false, err
	}
	e.sold, e.served, e.serving, e.pageEndpoints = sold, servedIDs, serving, pageEndpoints
	return e, true, nil
}

// directOf is the pages' entry for a model the build serves only in a direct format, ok false when it also serves
// another format, the build has no route for it, no rule prices it or its public name resolves elsewhere.
func (l *openRouterListing) directOf(m catalog.Model, prices map[catalog.ModelID]billing.Sold, endpoints []routing.Endpoint) (orModel, bool) {
	_, serves := m.Serving()
	serving, direct := m.ServingDirect()
	sold, priced := prices[m.ID]
	if _, routed := l.served[m.ID]; serves || !direct || !routed || !priced {
		return orModel{}, false
	}
	id, ok := l.publicID(m)
	if !ok {
		return orModel{}, false
	}
	served := make([]uuid.UUID, len(endpoints))
	for i, ep := range endpoints {
		served[i] = uuid.UUID(ep.ID)
	}
	e := orModel{model: m.ID, author: m.Author, search: strings.ToLower(id), sold: sold, served: served, serving: serving}
	e.ID, e.Name, e.pageEndpoints, e.rerank = id, nameOf(id), publicEndpointsOf(endpoints), rerankOnly(endpoints)
	return e, true
}

// rerankOnly reports whether a direct-only model's endpoints serve it as rerank and none as embeddings.
func rerankOnly(endpoints []routing.Endpoint) bool {
	var served routing.FormatSet
	for _, ep := range endpoints {
		served |= ep.Served
	}
	return served.Has(protocol.Rerank) && !served.Has(protocol.Embeddings)
}

// publicID is the name the model is served and fetched under: its standard ID, the slug without the internal version
// suffix ("acme/claude@20250929" is listed and called as "acme/claude"). The catalog lists a model only when that name
// resolves to it (catalog's requireListable), and a name that does not is left out of the list: a client could neither
// fetch the model by it nor call it, and the internal slug names a version the API does not accept.
func (l *openRouterListing) publicID(m catalog.Model) (string, bool) {
	id := catalog.Normalize(strings.SplitN(m.Slug, "@", 2)[0])
	r, err := l.snap.ResolvePublic(id)
	return id, err == nil && r.Model == m.ID
}

// orModel is one model of the list: the object as OpenRouter's shape has it, encoded once, and what the query filters
// and orders by, so a request reads neither a spec nor a price again.
type orModel struct {
	audiences *billing.AudiencePrices
	variants  []orModel
	orEntry
	endpoints []byte       // discovery response, encoded from the same build
	v1        modelEntries // the object beside OpenAI's and Anthropic's members, under each name /v1 lists it by
	body      []byte
	pricing   span // where the pricing member lies in body
	model     catalog.ModelID
	author    string
	search    string // the catalog name folded, for q
	prompt    platform.UnitPrice
	output    platform.UnitPrice
	average   platform.Exact // prompt + completion: the average the price orderings compare, undivided
	// sold, served and serving are what the public models and prices page needs from the same build: the audience price
	// layers, the endpoints this node serves and the limits and abilities the catalog declared. pageEndpoints carries
	// the public identity and attributes of each served endpoint, in codename order. They are set on the base entry,
	// before the variants split, so the page and the OpenRouter list describe one model with one price version.
	sold          billing.Sold
	served        []uuid.UUID
	serving       catalog.Serving
	pageEndpoints []publicEndpoint
	rerank        bool // served only as rerank (rerankOnly)
}

// orEntry is one model as OpenRouter's model object has it (spec `Model`): the members the catalog's spec and the price
// schedule fill, null for the required ones Axiom has no data for, and none of the optional ones it cannot fill
// (description, hugging_face_id, knowledge_cutoff, expiration_date, alias_target, benchmarks). A member made up to fill
// the shape would be read as data.
type orEntry struct {
	ID                  string         `json:"id"`
	CanonicalSlug       string         `json:"canonical_slug"`
	Name                string         `json:"name"`
	Created             int64          `json:"created"`
	Pricing             orPricing      `json:"pricing"`
	ContextLength       int64          `json:"context_length"`
	Architecture        orArchitecture `json:"architecture"`
	TopProvider         orTopProvider  `json:"top_provider"`
	PerRequestLimits    any            `json:"per_request_limits"`
	SupportedParameters []string       `json:"supported_parameters"`
	DefaultParameters   any            `json:"default_parameters"`
	SupportedVoices     any            `json:"supported_voices"`
	Reasoning           *orReasoning   `json:"reasoning,omitempty"`
	Links               orLinks        `json:"links"`
}

// orPricing is OpenRouter's price list (spec `PublicPricing`), one member per item whose unit one of its members has:
// dollars per token in the site's currency, which for the main site is the dollar, except web_search, which is per
// search, and image and image_output, which are per image. request is per request, input_audio_cache is per cached audio
// token, and discount and overrides have no counterpart in a sale schedule, so the members Axiom cannot fill are left
// out rather than written as zero, which would read as free. image is shown for the models that take images, image_token
// and internal_reasoning for the models that take images or reason, and image_output whenever the sale price has one
// (newORPricing). The prices are the standard service tier's below the first context
// threshold: the price the shape means by a model's price under default conditions.
type orPricing struct {
	Prompt            string `json:"prompt"`
	Completion        string `json:"completion"`
	InputCacheRead    string `json:"input_cache_read,omitempty"`
	InputCacheWrite   string `json:"input_cache_write,omitempty"`
	InputCacheWrite1h string `json:"input_cache_write_1h,omitempty"`
	InternalReasoning string `json:"internal_reasoning,omitempty"`
	Image             string `json:"image,omitempty"`
	ImageToken        string `json:"image_token,omitempty"`
	ImageOutput       string `json:"image_output,omitempty"`
	Audio             string `json:"audio,omitempty"`
	AudioOutput       string `json:"audio_output,omitempty"`
	WebSearch         string `json:"web_search,omitempty"`
	Request           string `json:"request,omitempty"`
}

// orArchitecture is OpenRouter's modalities (spec `ModelArchitecture`). tokenizer and instruct_type are left out: the
// catalog records neither.
type orArchitecture struct {
	Modality         string   `json:"modality"`
	InputModalities  []string `json:"input_modalities"`
	OutputModalities []string `json:"output_modalities"`
}

// orTopProvider is OpenRouter's top provider (spec `TopProviderInfo`): Axiom sells a model at one price and one limit, so
// the model's own are the top provider's. is_moderated is false: the gateway does not moderate content.
type orTopProvider struct {
	ContextLength       int64 `json:"context_length"`
	MaxCompletionTokens int64 `json:"max_completion_tokens"`
	IsModerated         bool  `json:"is_moderated"`
}

// orReasoning is OpenRouter's reasoning metadata (spec `ModelReasoning`). The catalog does not record whether reasoning
// is mandatory, so that required member is deliberately omitted (gateway.md). supports_max_tokens is present when the spec's
// thinking is Anthropic's budget form, which is reasoning.max_tokens in a request.
type orReasoning struct {
	SupportsMaxTokens bool `json:"supports_max_tokens,omitempty"`
}

// orLinks is OpenRouter's links (spec `ModelLinks`): details is the model's own path in this API, the only page Axiom has
// for a model.
type orLinks struct {
	Details string `json:"details"`
}

// newORModel is one model in OpenRouter's shape, listed and fetched as id, the model's public name. ok is false when the
// price schedule cannot fill the two members the shape requires of a price list: prompt and completion have no null, and
// a zero would say the model is free.
func newORModel(id string, m catalog.Model, s catalog.Serving, p catalog.Schedule) (orModel, bool, error) {
	prompt, pricedPrompt := p.BaseRate(catalog.ItemInput)
	out, pricedOutput := p.BaseRate(catalog.ItemOutput)
	if !pricedPrompt || !pricedOutput {
		return orModel{}, false, nil
	}
	d := m.Dialect()
	reasons := reasons(d, s.Abilities)
	entry := orEntry{
		ID: id, CanonicalSlug: id, Name: nameOf(id), Created: createdOf(m.ID), Pricing: newORPricing(p, s.Abilities),
		ContextLength: s.Context, Architecture: newORArchitecture(s.Abilities),
		TopProvider:         orTopProvider{ContextLength: s.Context, MaxCompletionTokens: s.MaxOutput},
		SupportedParameters: orParameters(parameterSupport(s, d)), Links: orLinks{Details: orListPath + "/" + id + "/endpoints"},
	}
	if reasons {
		entry.Reasoning = &orReasoning{SupportsMaxTokens: d.Thinking == catalog.ThinkingManual}
	}
	body, err := jsonx.MarshalCanonical(entry)
	if err != nil {
		return orModel{}, false, err
	}
	// The price orderings compare the average of the two prices; their sum orders the same way and needs no division.
	// Each is at most a thousand credits, so the sum cannot overflow.
	average, _ := prompt.Mul(1).Add(out.Mul(1)) //nolint:errcheck // cannot overflow: see above
	return orModel{
		orEntry: entry, body: body, pricing: pricingIn(body), model: m.ID, author: m.Author, prompt: prompt, output: out,
		search: strings.ToLower(id), average: average,
	}, true, nil
}

// span is a range of an encoded object's bytes; the zero span is none.
type span struct{ from, to int }

// pricingIn is where the pricing member of a canonically encoded object lies, with the comma before it, so that a
// visitor of a site that keeps its prices to members is sent the object without it (appendObject) and the build's
// encoding serves both. Canonical order puts architecture first, so the member always has a comma before it; its values
// are decimal strings, so the first '}' after it closes it; and a string value cannot hold the unescaped quote the
// match begins with, so the first match is the member. An object without one gives the zero span.
func pricingIn(body []byte) span {
	member := []byte(`,"pricing":{`)
	from := bytes.Index(body, member)
	if from < 0 {
		return span{}
	}
	return span{from, from + len(member) + bytes.IndexByte(body[from+len(member):], '}') + 1}
}

// appendObject appends body, without the bytes cut covers when hide is set.
func appendObject(buf, body []byte, cut span, hide bool) []byte {
	if !hide {
		return append(buf, body...)
	}
	return append(append(buf, body[:cut.from]...), body[cut.to:]...)
}

// reasons says whether the model reasons: the ability is what a request may ask for, and a spec that says the model does
// not think at all (thinking: "none") is the one claim that overrides it.
func reasons(d catalog.Dialect, a catalog.AbilitySet) bool {
	return a.Has(catalog.AbilityReasoning) && d.Thinking != catalog.ThinkingNone
}

// nameOf is the display name of a model the catalog keeps only a name for: the vendor's own, which is the part after the
// author ("claude-sonnet-4.5"). OpenRouter writes a title ("Claude Sonnet 4.5"), which Axiom has no data for and will not
// invent.
func nameOf(slug string) string {
	_, name, _ := strings.Cut(slug, "/")
	return name
}

// newORArchitecture is the modalities a request may carry. The catalog records images and documents apart from text and
// nothing else: audio and video inputs are not abilities, so they are not claimed.
func newORArchitecture(a catalog.AbilitySet) orArchitecture {
	inputs := []string{"text"}
	if a.Has(catalog.AbilityImages) {
		inputs = append(inputs, "image")
	}
	if a.Has(catalog.AbilityDocuments) {
		inputs = append(inputs, "file")
	}
	return orArchitecture{
		Modality: strings.Join(inputs, "+") + "->text", InputModalities: inputs, OutputModalities: []string{"text"},
	}
}

// newORPricing is the sale price as OpenRouter's price list. image_token and internal_reasoning are shown only for a
// model that takes images or reasons: the schedule falls back to the input or the output price for those items, so a
// text-only model would otherwise be listed with a price for something it cannot be charged for.
func newORPricing(p catalog.Schedule, a catalog.AbilitySet) orPricing {
	price := orPricing{
		Prompt:            orPrice(p, catalog.ItemInput),
		Completion:        orPrice(p, catalog.ItemOutput),
		InputCacheRead:    orPrice(p, catalog.ItemCacheRead),
		InputCacheWrite:   orPrice(p, catalog.ItemCacheWrite),
		InputCacheWrite1h: orPrice(p, catalog.ItemCacheWrite1h),
		Audio:             orPrice(p, catalog.ItemAudioIn),
		AudioOutput:       orPrice(p, catalog.ItemAudioOut),
		WebSearch:         orPrice(p, catalog.ItemWebSearch),
		Request:           orPrice(p, catalog.ItemRequest),
	}
	if a.Has(catalog.AbilityImages) {
		price.Image = orPrice(p, catalog.ItemImageInPiece)
		price.ImageToken = orPrice(p, catalog.ItemImageIn)
	}
	price.ImageOutput = orPrice(p, catalog.ItemImageOutPiece)
	if a.Has(catalog.AbilityReasoning) {
		price.InternalReasoning = orPrice(p, catalog.ItemReasoning)
	}
	return price
}

// orPrice is the item's price as OpenRouter writes prices, or "" for an item the schedule does not price. Code execution
// is per call and has no member in OpenRouter's price list, so it is not shown either.
func orPrice(p catalog.Schedule, it catalog.Item) string {
	price, ok := p.BaseRate(it)
	if !ok {
		return ""
	}
	return price.String()
}
