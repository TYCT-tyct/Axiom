package main

import (
	"context"
	"math"
	"slices"
	"strings"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"axiom/internal/accounts"
	"axiom/internal/billing"
	"axiom/internal/catalog"
	"axiom/internal/gateway"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/websearch"
)

// modelProjection is the public model list the node last built: *gateway.ModelList in a node, a fake in a test.
type modelProjection interface {
	Public(billing.Audience) []gateway.PublicModel
}

// ListPublicModels answers the website's models and prices page, anonymously, as the gateway answers a visitor without
// a key (gateway.PublicAudience). A site may keep its prices to signed-in members; the models, their limits and
// endpoints stay public, only the prices are left out.
func (c consoleAPI) ListPublicModels(ctx context.Context, request consoleapi.ListPublicModelsRequestObject) (consoleapi.ListPublicModelsResponseObject, error) {
	site := callOf(ctx).site
	audience, prices := gateway.PublicAudience(site)
	return consoleapi.ListPublicModels200JSONResponse(c.publicModels(request.Params, c.siteModels(site, audience), prices)), nil
}

// siteModels is what site publishes to audience on its public pages. A node builds one projection, from the main
// site's published prices (salePrices), so it is the main site's alone: another site's pages list none of its models
// or lines rather than the main site's.
func (c consoleAPI) siteModels(site accounts.Site, audience billing.Audience) []gateway.PublicModel {
	if !c.publishes(site) {
		return nil
	}
	return c.models.Public(audience)
}

// publishes says whether site's pages and accounts are shown the node's projection: only the main site's are.
func (c consoleAPI) publishes(site accounts.Site) bool { return c.models != nil && site.Main }

// ListAccountModels answers the console's models and prices page at the signed-in account's current tier. The account
// row is read in the session's own scope; a tier change shows on the next request. Prices are always part of this
// answer, whether or not the site publishes them to visitors: the caller is a member of the site. An account of a site
// the projection is not published on is offered none of it, as that site's public pages are not (siteModels).
func (c consoleAPI) ListAccountModels(ctx context.Context, request consoleapi.ListAccountModelsRequestObject) (consoleapi.ListAccountModelsResponseObject, error) {
	cl := callOf(ctx)
	var models []gateway.PublicModel
	if c.publishes(cl.site) {
		tier, err := c.accounts.AccountTier(ctx, cl.principal)
		if err != nil {
			return nil, err
		}
		models = c.siteModels(cl.site, billing.Audience{Account: cl.principal.AccountID(), Tier: tier})
	}
	return consoleapi.ListAccountModels200JSONResponse(c.publicModels(consoleapi.ListPublicModelsParams(request.Params), models, true)), nil
}

// publicModels filters the projected models and writes them in the contract's shape. Filtering here, not in the
// gateway, keeps the pages' three query parameters together with the shape they narrow. prices says whether this caller
// may see the sale prices; when it is false, a model's and an endpoint's pricing is left out rather than sent as zero.
func (c consoleAPI) publicModels(params consoleapi.ListPublicModelsParams, models []gateway.PublicModel, prices bool) consoleapi.PublicModelList {
	snap := c.catalogNow() // nil when stale: the catalog's facts are left out, as an older node does
	list := consoleapi.PublicModelList{Data: make([]consoleapi.PublicModel, 0, len(models))}
	classes := map[string]consoleapi.SourceClassName{}
	if c.classes != nil {
		for _, n := range c.classes.SourceClassNames() {
			classes[n.Slug] = consoleapi.SourceClassName{Slug: n.Slug, Name: n.Name, NameZh: n.NameZh}
		}
	}
	for _, m := range models {
		if params.Q != nil && !modelMatches(*params.Q, m) {
			continue
		}
		if params.Author != nil && !strings.EqualFold(*params.Author, m.Author) {
			continue
		}
		if params.Ability != nil && !slices.Contains(m.Abilities, string(*params.Ability)) {
			continue
		}
		body := publicModelBody(m, c.search, prices, classes)
		catalogFacts(&body, m, snap)
		list.Data = append(list.Data, body)
	}
	return list
}

func modelMatches(q string, m gateway.PublicModel) bool {
	q = strings.ToLower(strings.TrimSpace(q))
	return q == "" || strings.Contains(strings.ToLower(m.ID), q) || strings.Contains(strings.ToLower(m.Name), q)
}

// publicModelBody writes m in the contract's shape; classes names the source classes by slug, and an endpoint of a
// class no longer among them is published without one.
func publicModelBody(m gateway.PublicModel, engines []websearch.Engine, prices bool, classes map[string]consoleapi.SourceClassName) consoleapi.PublicModel {
	abilities := modelAbilities(m.Abilities)
	var pricing *consoleapi.ModelPricing
	if prices {
		modelPricing := publicPricing(m.Pricing)
		if len(engines) > 0 {
			searchPrices := make([]consoleapi.ModelSearchEnginePrice, 0, len(engines))
			for _, e := range engines {
				searchPrices = append(searchPrices, consoleapi.ModelSearchEnginePrice{
					Name: e.Name, PricePerSearch: e.PriceSearch.String(),
					PricePerExtraResult: e.PriceResult.String(), Default: e.Default,
				})
			}
			modelPricing.SearchEngines = &searchPrices
		}
		pricing = &modelPricing
	}
	endpoints := make([]consoleapi.PublicEndpoint, len(m.Endpoints))
	for i, e := range m.Endpoints {
		endpoints[i] = consoleapi.PublicEndpoint{
			Name: e.Name, ContextLength: e.ContextLength, MaxOutput: positive(e.MaxOutput), Streams: e.Streams,
			Abilities: modelAbilities(e.Abilities), Verified: e.Verified,
		}
		if prices {
			endpointPricing := publicPricing(e.Pricing)
			endpoints[i].Pricing = &endpointPricing
		}
		if e.Quantization != "" {
			quantization := e.Quantization
			endpoints[i].Quantization = &quantization
		}
		endpointRecord(&endpoints[i], e, classes)
	}
	return consoleapi.PublicModel{
		Id: m.ID, Name: m.Name, Author: m.Author,
		ContextLength: m.ContextLength, MaxOutput: positive(m.MaxOutput), Streams: m.Streams,
		Abilities: abilities,
		Pricing:   pricing,
		Endpoints: &endpoints,
	}
}

// endpointRecord adds what quality measured of e: its source class, product score, uptime and recent speeds, each
// left out while it is not known rather than sent as zero.
func endpointRecord(out *consoleapi.PublicEndpoint, e gateway.PublicEndpoint, classes map[string]consoleapi.SourceClassName) {
	if class, ok := classes[e.SourceClass]; ok {
		out.SourceClass = &class
	}
	if e.Score != nil {
		score := math.Round(*e.Score*10) / 10
		out.QualityScore = &score
	}
	for i, field := range []**consoleapi.EndpointUptime{&out.UptimeLast5m, &out.UptimeLast30m, &out.UptimeLast1d} {
		if percent, ok := e.Recent.Percent(i); ok {
			*field = &percent
		}
	}
	if p, ok := e.Recent.LatencyMS(); ok {
		out.LatencyLast30m = &consoleapi.EndpointPercentiles{P50: p[0], P75: p[1], P90: p[2], P99: p[3]}
	}
	if p, ok := e.Recent.Speeds(); ok {
		out.ThroughputLast30m = &consoleapi.EndpointPercentiles{P50: p[0], P75: p[1], P90: p[2], P99: p[3]}
	}
}

func modelAbilities(abilities []string) []consoleapi.ModelAbility {
	out := make([]consoleapi.ModelAbility, len(abilities))
	for i, ability := range abilities {
		out[i] = consoleapi.ModelAbility(ability)
	}
	return out
}

// publicPricing writes a schedule view in the contract's shape. It is used for a model's cheapest endpoint and for each
// endpoint's own price, so the two can never describe the same schedule differently. It also names each item's
// headline rate and its display amount, so every frontend shows the same list price (#695).
func publicPricing(pricing catalog.ScheduleView) consoleapi.ModelPricing {
	basis := make([]consoleapi.ModelItem, len(pricing.Basis))
	for i, item := range pricing.Basis {
		basis[i] = consoleapi.ModelItem(item.String())
	}
	rates := make([]consoleapi.ModelRate, len(pricing.Rates))
	var headlined catalog.ItemSet
	for i, rate := range pricing.Rates {
		// The view lists service tiers in enumeration order with standard first, so the first base-band rate of an
		// item is the standard tier's, or the first offered tier's when standard leaves the item out.
		headline := rate.Base && !headlined.Has(rate.Item)
		if headline {
			headlined.Add(rate.Item)
		}
		per := consoleapi.N1
		if rate.Item.Unit() == catalog.UnitToken {
			per = consoleapi.N1e06
		}
		display := string(rate.Price.Mul(int64(per)).AppendDecimal(nil))
		body := consoleapi.ModelRate{
			ServiceTier:   consoleapi.ModelServiceTier(rate.ServiceTier.String()),
			Item:          consoleapi.ModelItem(rate.Item.String()),
			Unit:          consoleapi.ModelUnit(rate.Item.Unit().String()),
			Amount:        rate.Price.String(),
			Headline:      &headline,
			DisplayAmount: &display,
			DisplayPer:    &per,
		}
		if !rate.Base {
			above := rate.Above
			body.Above = &above
		}
		rates[i] = body
	}
	return consoleapi.ModelPricing{
		Currency: pricing.Currency.String(),
		Basis:    basis,
		Rates:    rates,
	}
}

// catalogFacts adds what the catalog says of m besides its sale: the author's name, its profile, family and alias, its
// modalities and type, the parameters it honours and the vendor's US-dollar price (docs/domains/catalog.md「公开读取」).
// Without a snapshot, or for a model the snapshot lacks, they are left out, as an older node leaves them.
func catalogFacts(body *consoleapi.PublicModel, m gateway.PublicModel, snap *catalog.Snapshot) {
	if m.SupportedParameters != nil {
		params := slices.Clone(m.SupportedParameters)
		body.SupportedParameters = &params
	}
	if snap == nil {
		return
	}
	cm, ok := snap.Model(m.Catalog)
	if !ok {
		return
	}
	body.AuthorName = &cm.AuthorName
	profile := cm.Profile()
	body.Description, body.DescriptionZh = nonEmpty(profile.Description), nonEmpty(profile.DescriptionZh)
	body.OpenWeights = profile.OpenWeights
	if !profile.Released.IsZero() {
		body.Released = &openapi_types.Date{Time: profile.Released}
	}
	body.Family = nonEmpty(cm.Family)
	if alias, ok := snap.AliasOf(m.Catalog); ok {
		body.Alias = &alias
	}
	inputs, outputs, kind := modalities(cm, m.Rerank)
	body.InputModalities, body.OutputModalities, body.Type = &inputs, &outputs, &kind
	if price, ok := snap.ReferencePrice(m.Catalog, "USD"); ok {
		pricing := publicPricing(price.Schedule.View())
		body.ReferencePricing = &pricing
	}
}

// positive is n, or nil when it is not a positive number: a limit not declared is left out, never sent as 0.
func positive(n int64) *int64 {
	if n <= 0 {
		return nil
	}
	return &n
}

func nonEmpty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// modalities are cm's modalities in the contract's shape and the type the pages file it under: rerank for a model
// served only as rerank (gateway.PublicModel.Rerank), which reads text and answers with a ranking in text; otherwise the
// last of image and audio it outputs, embedding for vectors, else text.
func modalities(cm catalog.Model, rerank bool) (inputs []consoleapi.PublicModelInputModalities, outputs []consoleapi.PublicModelOutputModalities, kind consoleapi.PublicModelType) {
	if rerank {
		return []consoleapi.PublicModelInputModalities{consoleapi.PublicModelInputModalitiesText},
			[]consoleapi.PublicModelOutputModalities{consoleapi.PublicModelOutputModalitiesText}, consoleapi.PublicModelTypeRerank
	}
	in, out := cm.Modalities()
	kind = consoleapi.PublicModelTypeText
	for _, m := range in {
		inputs = append(inputs, consoleapi.PublicModelInputModalities(m))
	}
	for _, m := range out {
		outputs = append(outputs, consoleapi.PublicModelOutputModalities(m))
		if m != "text" {
			kind = consoleapi.PublicModelType(m)
		}
	}
	return inputs, outputs, kind
}

// catalogNow is the catalog's current snapshot, or nil when there is none or it is stale: the public reads then leave
// out what only the catalog knows rather than fail.
func (c consoleAPI) catalogNow() *catalog.Snapshot {
	if c.catalog == nil {
		return nil
	}
	snap, err := c.catalog.Current()
	if err != nil {
		return nil
	}
	return snap
}
