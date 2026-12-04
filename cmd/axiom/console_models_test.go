package main

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/accounts"
	"axiom/internal/billing"
	"axiom/internal/catalog"
	"axiom/internal/gateway"
	"axiom/internal/platform"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/jsonx"
	"axiom/internal/platform/pg"
	"axiom/internal/quality"
)

type fakeModelProjection struct {
	audience billing.Audience
	models   []gateway.PublicModel
}

func (f *fakeModelProjection) Public(a billing.Audience) []gateway.PublicModel {
	f.audience = a
	return f.models
}

func TestPublicModelsFilterAndProject(t *testing.T) {
	tier := accounts.TierID{}
	price := func(text string) platform.UnitPrice {
		t.Helper()
		p, err := platform.ParseUnitPrice(text)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	fake := &fakeModelProjection{models: []gateway.PublicModel{
		{
			ID: "acme/claude-sonnet", Name: "claude-sonnet", Author: "Acme", ContextLength: 200000, MaxOutput: 64000, Streams: true,
			Abilities: []string{"tools", "reasoning"},
			Pricing:   catalog.ScheduleView{Currency: platform.CurrencyNone, Basis: []catalog.Item{catalog.ItemInput}},
		},
		{
			ID: "other/haiku", Name: "haiku", Author: "other", ContextLength: 100000, MaxOutput: 8000,
			Abilities: []string{"tools"},
			Pricing: catalog.ScheduleView{Currency: platform.CurrencyNone, Rates: []catalog.ScheduleRate{
				{ServiceTier: catalog.ServiceTierStandard, Base: true, Item: catalog.ItemInput, Price: price("0.000001")},
				{ServiceTier: catalog.ServiceTierStandard, Base: true, Item: catalog.ItemRequest, Price: price("0.01")},
				{ServiceTier: catalog.ServiceTierStandard, Above: 0, Item: catalog.ItemInput, Price: price("0.000003")},
				{ServiceTier: catalog.ServiceTierStandard, Above: 0, Item: catalog.ItemCacheWrite, Price: price("0.000004")},
				{ServiceTier: catalog.ServiceTierPriority, Base: true, Item: catalog.ItemInput, Price: price("0.000005")},
				{ServiceTier: catalog.ServiceTierPriority, Base: true, Item: catalog.ItemOutput, Price: price("0.000004")},
				{ServiceTier: catalog.ServiceTierPriority, Above: 100000, Item: catalog.ItemOutput, Price: price("0.000002")},
			}},
			Endpoints: []gateway.PublicEndpoint{{
				Name: "g-haiku", ContextLength: 100000, MaxOutput: 8000, Streams: true,
				Abilities: []string{"tools"}, Quantization: "fp8", Verified: true,
				Pricing: catalog.ScheduleView{Currency: platform.CurrencyNone, Basis: []catalog.Item{catalog.ItemInput}},
			}},
		},
	}}
	api := consoleAPI{models: fake}
	ctx := context.WithValue(context.Background(), callKey{}, call{site: accounts.Site{Main: true, DefaultTier: tier, ModelPricesPublic: true, ModelPricesPublicReady: true}})
	call := func(params consoleapi.ListPublicModelsParams) consoleapi.PublicModelList {
		t.Helper()
		response, err := api.ListPublicModels(ctx, consoleapi.ListPublicModelsRequestObject{Params: params})
		if err != nil {
			t.Fatal(err)
		}
		return consoleapi.PublicModelList(response.(consoleapi.ListPublicModels200JSONResponse))
	}

	if got := call(consoleapi.ListPublicModelsParams{}); len(got.Data) != 2 || fake.audience != (billing.Audience{}) {
		t.Fatalf("all models: %+v audience %+v", got, fake.audience)
	}
	sonnet, other, acme := "SONNET", "other/", "ACME"
	reasoning, images := consoleapi.ModelAbilityReasoning, consoleapi.ModelAbilityImages
	for _, tc := range []struct {
		name   string
		params consoleapi.ListPublicModelsParams
		want   []string
	}{
		{"q by name", consoleapi.ListPublicModelsParams{Q: &sonnet}, []string{"acme/claude-sonnet"}},
		{"q by public id", consoleapi.ListPublicModelsParams{Q: &other}, []string{"other/haiku"}},
		{"author, ignoring case", consoleapi.ListPublicModelsParams{Author: &acme}, []string{"acme/claude-sonnet"}},
		{"ability", consoleapi.ListPublicModelsParams{Ability: &reasoning}, []string{"acme/claude-sonnet"}},
		{"ability no model has", consoleapi.ListPublicModelsParams{Ability: &images}, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var ids []string
			for _, m := range call(tc.params).Data {
				ids = append(ids, m.Id)
			}
			if diff := cmp.Diff(tc.want, ids); diff != "" {
				t.Errorf("models (-want +got):\n%s", diff)
			}
		})
	}

	body := call(consoleapi.ListPublicModelsParams{Q: &other}).Data[0]
	zero, above := int64(0), int64(100000)
	quantization := "fp8"
	endpoints := []consoleapi.PublicEndpoint{{
		Name: "g-haiku", ContextLength: 100000, MaxOutput: positive(8000), Streams: true,
		Abilities: []consoleapi.ModelAbility{consoleapi.ModelAbilityTools}, Quantization: &quantization, Verified: true,
		Pricing: &consoleapi.ModelPricing{
			Currency: "XXX",
			Basis:    []consoleapi.ModelItem{consoleapi.ModelItemInput},
			Rates:    []consoleapi.ModelRate{},
		},
	}}
	// The headline is each item's first base-band rate: standard's input and request, and priority's output because
	// standard does not price it; an explicit band above 0 is not the base band, so cache_write, priced only there, has
	// no headline at all.
	rate := func(tier consoleapi.ModelServiceTier, item consoleapi.ModelItem, unit consoleapi.ModelUnit, amount string, above *int64, headline bool, shown string, per consoleapi.ModelRateDisplayPer) consoleapi.ModelRate {
		return consoleapi.ModelRate{
			ServiceTier: tier, Item: item, Unit: unit, Amount: amount, Above: above,
			Headline: &headline, DisplayAmount: &shown, DisplayPer: &per,
		}
	}
	pricing := consoleapi.ModelPricing{
		Currency: "XXX",
		Basis:    []consoleapi.ModelItem{},
		Rates: []consoleapi.ModelRate{
			rate(consoleapi.Standard, consoleapi.ModelItemInput, consoleapi.ModelUnitToken, "0.000001", nil, true, "1", consoleapi.N1e06),
			rate(consoleapi.Standard, consoleapi.ModelItemRequest, consoleapi.ModelUnitUse, "0.01", nil, true, "0.01", consoleapi.N1),
			rate(consoleapi.Standard, consoleapi.ModelItemInput, consoleapi.ModelUnitToken, "0.000003", &zero, false, "3", consoleapi.N1e06),
			rate(consoleapi.Standard, consoleapi.ModelItemCacheWrite, consoleapi.ModelUnitToken, "0.000004", &zero, false, "4", consoleapi.N1e06),
			rate(consoleapi.Priority, consoleapi.ModelItemInput, consoleapi.ModelUnitToken, "0.000005", nil, false, "5", consoleapi.N1e06),
			rate(consoleapi.Priority, consoleapi.ModelItemOutput, consoleapi.ModelUnitToken, "0.000004", nil, true, "4", consoleapi.N1e06),
			rate(consoleapi.Priority, consoleapi.ModelItemOutput, consoleapi.ModelUnitToken, "0.000002", &above, false, "2", consoleapi.N1e06),
		},
	}
	want := consoleapi.PublicModel{
		Id: "other/haiku", Name: "haiku", Author: "other", ContextLength: 100000, MaxOutput: positive(8000),
		Abilities: []consoleapi.ModelAbility{consoleapi.ModelAbilityTools},
		Pricing:   &pricing,
		Endpoints: &endpoints,
	}
	if diff := cmp.Diff(want, body); diff != "" {
		t.Errorf("body (-want +got):\n%s", diff)
	}
}

// TestPublicPricingDisplayAmountIsExact: the display amount is the unit price moved six places for a token and kept for
// every other unit, without rounding at either end of the unit price's range.
func TestPublicPricingDisplayAmountIsExact(t *testing.T) {
	for _, tc := range []struct {
		item   catalog.Item
		amount string
		want   string
		per    consoleapi.ModelRateDisplayPer
	}{
		{catalog.ItemInput, "0.000000000000001", "0.000000001", consoleapi.N1e06},
		{catalog.ItemOutput, "1000", "1000000000", consoleapi.N1e06},
		{catalog.ItemCacheRead, "0.0000003", "0.3", consoleapi.N1e06},
		{catalog.ItemImageOutPiece, "0.000000000000001", "0.000000000000001", consoleapi.N1},
		{catalog.ItemAudioInSecond, "1000", "1000", consoleapi.N1},
		{catalog.ItemInput, "0", "0", consoleapi.N1e06},
	} {
		price, err := platform.ParseUnitPrice(tc.amount)
		if err != nil {
			t.Fatal(err)
		}
		got := publicPricing(catalog.ScheduleView{Rates: []catalog.ScheduleRate{{Base: true, Item: tc.item, Price: price}}}).Rates[0]
		if *got.DisplayAmount != tc.want || *got.DisplayPer != tc.per || !*got.Headline {
			t.Errorf("%s at %s: display %s per %v headline %v, want %s per %v headline", tc.item, tc.amount, *got.DisplayAmount, *got.DisplayPer, *got.Headline, tc.want, tc.per)
		}
	}
}

// TestPublicModelsOmitPricesWhenHidden: when the site keeps its prices to signed-in members, the anonymous projection
// leaves out the model's and the endpoint's pricing rather than zeroing them, and the model itself stays.
func TestPublicModelsOmitPricesWhenHidden(t *testing.T) {
	fake := pricedFakeModel(t)
	api := consoleAPI{models: fake}
	list := api.publicModels(consoleapi.ListPublicModelsParams{}, fake.Public(billing.Audience{}), false)
	if len(list.Data) != 1 || list.Data[0].Pricing != nil || (*list.Data[0].Endpoints)[0].Pricing != nil {
		t.Fatalf("hidden prices: %+v", list)
	}
	if list.Data[0].Id != "acme/alpha" {
		t.Errorf("the model list changed to %+v", list.Data)
	}
}

func consoleBase(t *testing.T) commandLine {
	t.Helper()
	c, _ := ownerFixture.get(t, buildOwnerDatabase)
	return c
}

func TestModelsPickTheAudienceOfThePage(t *testing.T) {
	t.Parallel()
	currency, err := platform.ParseCurrency("USD")
	if err != nil {
		t.Fatal(err)
	}
	fake := &fakeModelProjection{models: []gateway.PublicModel{{
		ID: "acme/alpha", Name: "alpha", Author: "Acme", ContextLength: 1000, MaxOutput: 100, Streams: true,
		Pricing: catalog.ScheduleView{Currency: currency},
	}}}
	c := startNodeWithModels(consoleBase(t), &testClock{now: time.Now()}, false, fake)
	site, _, err := c.svc.SiteForHost(consoleHost)
	if err != nil {
		t.Fatal(err)
	}
	if rec := c.do(http.MethodGet, "/models", ""); rec.Code != http.StatusOK {
		t.Fatalf("public models: %d %s", rec.Code, rec.Body)
	}
	public := fake.audience
	if public.Tier != site.DefaultTier || public.Account != (billing.Audience{}).Account {
		t.Errorf("anonymous audience: %+v, want the site's default tier %v", public, site.DefaultTier)
	}
	s := c.signIn(ownerEmail, ownerPassword)
	if rec := c.do(http.MethodGet, "/models/account", "", as(s)); rec.Code != http.StatusOK {
		t.Fatalf("account models: %d %s", rec.Code, rec.Body)
	}
	if fake.audience.Account == public.Account || fake.audience.Tier != site.DefaultTier {
		t.Errorf("account audience: %+v, want the owner's account at tier %v", fake.audience, site.DefaultTier)
	}
}

// pricedFakeModel is one public model whose model and endpoint both carry a price.
func pricedFakeModel(t *testing.T) *fakeModelProjection {
	t.Helper()
	currency, err := platform.ParseCurrency("USD")
	if err != nil {
		t.Fatal(err)
	}
	return &fakeModelProjection{models: []gateway.PublicModel{{
		ID: "acme/alpha", Name: "alpha", Author: "Acme", ContextLength: 1000, MaxOutput: 100, Streams: true,
		Pricing: catalog.ScheduleView{Currency: currency},
		Endpoints: []gateway.PublicEndpoint{{
			Name: "g-alpha", ContextLength: 1000, MaxOutput: 100, Streams: true,
			Pricing: catalog.ScheduleView{Currency: currency},
		}},
	}}}
}

// readModelList reads the models endpoint and checks it answered the one model with one endpoint the fake publishes.
func readModelList(t *testing.T, c consoleFixture, path string, mods ...mod) consoleapi.PublicModelList {
	t.Helper()
	rec := c.do(http.MethodGet, path, "", mods...)
	if rec.Code != http.StatusOK {
		t.Fatalf("%s: %d %s", path, rec.Code, rec.Body)
	}
	var list consoleapi.PublicModelList
	decode(t, rec, &list)
	if len(list.Data) != 1 || list.Data[0].Endpoints == nil || len(*list.Data[0].Endpoints) != 1 {
		t.Fatalf("%s: %+v", path, list)
	}
	return list
}

// pricesShown says whether the model and its endpoint both carry a price.
func pricesShown(list consoleapi.PublicModelList) bool {
	return list.Data[0].Pricing != nil && (*list.Data[0].Endpoints)[0].Pricing != nil
}

// setModelPricesPublicReady publishes whether every live node can hide prices.
func setModelPricesPublicReady(t *testing.T, db *pg.DB, ready bool) {
	t.Helper()
	if err := db.Tx(t.Context(), pg.PlatformScope(), func(tx pg.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO platform.model_prices_public_readiness (id, enabled)
			VALUES (true, $1) ON CONFLICT (id) DO UPDATE SET enabled = excluded.enabled, updated_at = clock_timestamp()`, ready)
		return err
	}); err != nil {
		t.Fatal(err)
	}
}

// setModelPricesPublic stores the site's choice and reloads this node's snapshot.
func setModelPricesPublic(t *testing.T, c consoleFixture, v bool) {
	t.Helper()
	if err := c.db.Tx(t.Context(), pg.PlatformScope(), func(tx pg.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO accounts.site_settings (site_id, model_prices_public)
			SELECT id, $1 FROM accounts.sites WHERE is_main
			ON CONFLICT (site_id) DO UPDATE SET model_prices_public = excluded.model_prices_public`, v)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if err := c.svc.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
}

// TestModelPricesFollowTheSiteSetting: the anonymous models endpoint answers with prices while the site publishes
// them and without any when it keeps them to signed-in members; the signed-in account's endpoint keeps its prices in
// both states. The setting is read from the database through the node's snapshot, as a request would see it.
func TestModelPricesFollowTheSiteSetting(t *testing.T) {
	t.Parallel()
	c := startNodeWithModels(consoleBase(t), &testClock{now: time.Now()}, false, pricedFakeModel(t))
	if !pricesShown(readModelList(t, c, "/models")) {
		t.Fatal("a site that sets nothing: the anonymous page has no prices, want public")
	}

	setModelPricesPublicReady(t, c.db, true)
	setModelPricesPublic(t, c, false)
	hidden := readModelList(t, c, "/models")
	if pricesShown(hidden) {
		t.Fatal("prices kept to members: the anonymous page still has model or endpoint prices")
	}
	if hidden.Data[0].Id != "acme/alpha" {
		t.Fatalf("prices kept to members: the model list changed to %+v", hidden.Data)
	}
	s := c.signIn(ownerEmail, ownerPassword)
	if !pricesShown(readModelList(t, c, "/models/account", as(s))) {
		t.Fatal("prices kept to members: the signed-in account lost its prices")
	}

	// An old node that cannot hide prices is live: every node falls back to public, so a request served by either
	// node gives the same answer instead of leaking on one.
	setModelPricesPublicReady(t, c.db, false)
	if err := c.svc.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	if !pricesShown(readModelList(t, c, "/models")) {
		t.Fatal("with an old node live: the anonymous page hid prices that node still returns")
	}
	if !pricesShown(readModelList(t, c, "/models/account", as(s))) {
		t.Fatal("with an old node live: the signed-in account lost its prices")
	}
	setModelPricesPublicReady(t, c.db, true)
	if err := c.svc.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	if pricesShown(readModelList(t, c, "/models")) {
		t.Fatal("after the old node left: the anonymous page still has prices")
	}

	setModelPricesPublic(t, c, true)
	if !pricesShown(readModelList(t, c, "/models")) {
		t.Fatal("prices public again: the anonymous page has no prices")
	}
}

func TestModelsEndpoints(t *testing.T) {
	t.Parallel()
	c := newConsoleFixture(t)
	// The website reads the public projection without a session; an empty catalog is an empty list, not an error.
	rec := c.do(http.MethodGet, "/models", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("public models: %d %s", rec.Code, rec.Body)
	}
	// The console's account prices need a session.
	if rec := c.do(http.MethodGet, "/models/account", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("account models without a session: %d", rec.Code)
	}
	s := c.signIn(ownerEmail, ownerPassword)
	if rec := c.do(http.MethodGet, "/models/account", "", as(s)); rec.Code != http.StatusOK {
		t.Errorf("account models: %d %s", rec.Code, rec.Body)
	}
	for _, query := range []string{"ability=telepathy", "q=" + strings.Repeat("a", 101)} {
		if rec := c.do(http.MethodGet, "/models?"+query, ""); rec.Code != http.StatusBadRequest {
			t.Errorf("models?%s: %d", query, rec.Code)
		}
	}
	if rec := c.do(http.MethodGet, "/models", "", atHost("unknown.example")); rec.Code != http.StatusNotFound {
		t.Errorf("unknown host: %d", rec.Code)
	}
}

// TestEndpointRecordLeavesOutWhatIsNotKnown: an endpoint's class is published by its names, its score, uptime and speeds
// as measured, a valid score of 0 too; a class no longer live, a score not measured and a window not known are left
// out, not sent as zero.
// TestRerankModelIsItsOwnType: a model served only as rerank is filed as rerank, writing text, never as embeddings.
func TestRerankModelIsItsOwnType(t *testing.T) {
	t.Parallel()
	inputs, outputs, kind := modalities(catalog.Model{}, true)
	want := []consoleapi.PublicModelOutputModalities{consoleapi.PublicModelOutputModalitiesText}
	if kind != consoleapi.PublicModelTypeRerank || !slices.Equal(outputs, want) || len(inputs) != 1 {
		t.Errorf("a rerank model is %v, reading %v and writing %v; want rerank, reading and writing text", kind, inputs, outputs)
	}
}

// TestUnknownMaxOutputIsLeftOut: a model or endpoint that declares no output limit, as a direct-only model may, is sent
// without max_output rather than with 0, which the contract's minimum of 1 forbids.
func TestUnknownMaxOutputIsLeftOut(t *testing.T) {
	t.Parallel()
	limit := int64(100)
	for _, tc := range []struct {
		name string
		max  int64
		want *int64
	}{{"declared", 100, &limit}, {"unknown", 0, nil}} {
		body := publicModelBody(gateway.PublicModel{MaxOutput: tc.max, Endpoints: []gateway.PublicEndpoint{{MaxOutput: tc.max}}}, nil, false, nil)
		if diff := cmp.Diff(tc.want, body.MaxOutput); diff != "" {
			t.Errorf("%s: model max_output (-want +got):\n%s", tc.name, diff)
		}
		if diff := cmp.Diff(tc.want, (*body.Endpoints)[0].MaxOutput); diff != "" {
			t.Errorf("%s: endpoint max_output (-want +got):\n%s", tc.name, diff)
		}
	}
}

func TestEndpointRecordLeavesOutWhatIsNotKnown(t *testing.T) {
	classes := map[string]consoleapi.SourceClassName{"relay": {Slug: "relay", Name: "Relay", NameZh: "中转"}}
	score, zero := 87.25, 0.0
	measured := gateway.PublicEndpoint{SourceClass: "relay", Score: &score, Recent: quality.Recent{
		Uptime: [3]float64{1, 0.5, 0.9}, UptimeKnown: [3]bool{true, false, true},
		Latency: [4]time.Duration{time.Second, time.Second, time.Second, time.Second}, Throughput: [4]float64{40, 30, 20, 10},
	}}
	for _, tc := range []struct {
		name string
		in   gateway.PublicEndpoint
		want string
	}{
		{"measured", measured, `{"abilities":[],"context_length":0,"latency_last_30m":{"p50":1000,"p75":1000,"p90":1000,"p99":1000},"name":"","quality_score":87.3,"source_class":{"name":"Relay","name_zh":"中转","slug":"relay"},"streams":false,"throughput_last_30m":{"p50":40,"p75":30,"p90":20,"p99":10},"uptime_last_1d":90,"uptime_last_5m":100,"verified":false}`},
		{"unknown", gateway.PublicEndpoint{SourceClass: "retired"}, `{"abilities":[],"context_length":0,"name":"","streams":false,"verified":false}`},
		{"scored zero", gateway.PublicEndpoint{Score: &zero}, `{"abilities":[],"context_length":0,"name":"","quality_score":0,"streams":false,"verified":false}`},
	} {
		var out consoleapi.PublicEndpoint
		endpointRecord(&out, tc.in, classes)
		got, err := jsonx.MarshalCanonical(out)
		if err != nil || string(got) != tc.want {
			t.Errorf("%s: %s %v\nwant %s", tc.name, got, err, tc.want)
		}
	}
}
