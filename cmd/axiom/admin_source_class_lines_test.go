package main

import (
	"net/http/httptest"
	"slices"
	"testing"
	"time"
	"uuid"

	"axiom/internal/catalog"
	"axiom/internal/platform/adminapi"
	"axiom/internal/quality"
	"axiom/internal/routing"
	"axiom/internal/suppliers"
)

func TestSourceClassLines(t *testing.T) {
	router, err := routing.New(routing.Config{})
	if err != nil {
		t.Fatal(err)
	}
	classes := []quality.SourceClass{{Slug: "official"}, {Slug: "relay", Fallback: true}, {Slug: "empty"}}
	if out := sourceClassList(classes, router.LineClassCounts(), nil); out.Classes[0].Lines != nil {
		t.Fatal("returned lines before the node published a snapshot")
	}
	fallback := quality.New(nil).MeasuredFor(suppliers.Routable{}, time.Now()).Class
	var tiers catalog.ServiceTierSet
	tiers.Add(catalog.ServiceTierStandard)
	var endpoints []routing.Endpoint
	for _, ep := range []struct{ line, class string }{
		{"zulu", "official"}, {"alpha", "official"}, {"zulu", "official"}, {"zulu", fallback},
	} {
		endpoints = append(endpoints, routing.Endpoint{ID: routing.EndpointID(uuid.NewV7()), Model: catalog.ModelID(uuid.NewV7()), Codename: ep.line, Class: routing.Class(ep.class), Context: 1, ServiceTiers: tiers})
	}
	for _, owner := range []routing.Owner{
		{Site: routing.SiteID(uuid.NewV7())},
		{Account: routing.AccountID(uuid.NewV7())},
	} {
		private := endpoints[0]
		private.ID = routing.EndpointID(uuid.NewV7())
		private.Codename = "private"
		private.Owner = owner
		endpoints = append(endpoints, private)
	}
	snap, err := router.NewSnapshot(time.Now(), endpoints, nil)
	if err != nil {
		t.Fatal(err)
	}
	router.Replace(snap)
	profiles := []suppliers.LineProfile{{Codename: "zulu", Name: "Public Z"}}
	response := adminapi.ListSourceClasses200JSONResponse(sourceClassList(classes, router.LineClassCounts(), profiles))
	rec := httptest.NewRecorder()
	if err := response.VisitListSourceClassesResponse(rec); err != nil {
		t.Fatal(err)
	}
	var out adminapi.SourceClassList
	decode(t, rec, &out)
	for i, want := range [][]adminapi.SourceClassLine{
		{{Codename: "alpha", Name: "alpha", Endpoints: 1}, {Codename: "zulu", Name: "Public Z", Endpoints: 2}},
		{{Codename: "zulu", Name: "Public Z", Endpoints: 1}},
		{},
	} {
		if got := out.Classes[i].Lines; got == nil || *got == nil || !slices.Equal(*got, want) {
			t.Errorf("%s lines: got %v, want %v", classes[i].Slug, got, want)
		}
	}
}
