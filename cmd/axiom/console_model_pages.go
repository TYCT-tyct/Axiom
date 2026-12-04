package main

import (
	"cmp"
	"context"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"
	"uuid"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"axiom/internal/catalog"
	"axiom/internal/gateway"
	"axiom/internal/observability"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
	"axiom/internal/suppliers"
)

// The models pages' public reads (docs/domains/model-pages.md「汇总表」): the site's published models and lines
// from the projection, named and measured from the rollups. Every number comes from Axiom's own calls on the site; a
// number with no calls behind it is left out, never 0.

// publicCache is what a public read may be cached for, by the browser and by pageCache.
const publicCache = "public, max-age=60"

// pageTTL is how long pageCache keeps an answer: the rollups fill once a minute.
const pageTTL = time.Minute

// pageCache keeps each site's public answers for pageTTL, so that every visitor of a minute costs one read of the
// rollups per node. Its keys are a site and an operation with its parameters, which the catalog bounds; an expired
// entry is dropped when another is stored.
type pageCache struct {
	mu      sync.Mutex
	entries map[string]pageEntry
}

type pageEntry struct {
	at    time.Time
	value any
}

// cached is key's answer from c when it is fresh, built and kept otherwise. A nil cache builds every time. Two requests
// that miss together both build: a minute's answer is cheap enough that waiting on each other is not worth a lock.
func cached[T any](c *pageCache, key string, now time.Time, build func() (T, error)) (T, error) {
	if c == nil {
		return build()
	}
	c.mu.Lock()
	e, ok := c.entries[key]
	c.mu.Unlock()
	if ok && now.Sub(e.at) < pageTTL {
		return e.value.(T), nil //nolint:forcetypeassert // only this function stores under a key, with the key's T
	}
	v, err := build()
	if err != nil {
		return v, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.entries == nil {
		c.entries = map[string]pageEntry{}
	}
	maps.DeleteFunc(c.entries, func(_ string, e pageEntry) bool { return now.Sub(e.at) >= pageTTL })
	c.entries[key] = pageEntry{at: now, value: v}
	return v, nil
}

// pageView is the site's published models as the pages see them: the projection the gateway built, by public ID and by
// catalog model, with the lines each is published on, and the catalog snapshot names are resolved in.
type pageView struct {
	site      uuid.UUID
	snap      *catalog.Snapshot // nil while the catalog has none
	models    []gateway.PublicModel
	byID      map[string]int
	byCatalog map[catalog.ModelID]string
	lines     map[string]map[string]bool // public model ID to the codenames it is published on
}

func (c consoleAPI) pageView(ctx context.Context) pageView {
	site := callOf(ctx).site
	audience, _ := gateway.PublicAudience(site)
	v := pageView{site: uuid.UUID(site.ID), byID: map[string]int{}, byCatalog: map[catalog.ModelID]string{}, lines: map[string]map[string]bool{}}
	if c.models != nil {
		v.models = c.models.Public(audience)
	}
	if c.catalog != nil {
		v.snap, _ = c.catalog.Current() //nolint:errcheck // a stale catalog only leaves names unresolved
	}
	for i, m := range v.models {
		v.byID[m.ID] = i
		v.byCatalog[m.Catalog] = m.ID
		v.lines[m.ID] = map[string]bool{}
		for _, e := range m.Endpoints {
			v.lines[m.ID][e.Name] = true
		}
	}
	return v
}

// model is the published model with the public ID author/name; false when the site publishes none.
func (v pageView) model(author, name string) (gateway.PublicModel, bool) {
	i, ok := v.byID[author+"/"+name]
	if !ok {
		return gateway.PublicModel{}, false
	}
	return v.models[i], true
}

// place names a rollup row: the public model and the line it is on. The line is empty for a call no line answered and
// for a line the site does not publish the model on; ok is false for a row of no model the site publishes.
func (v pageView) place(k observability.PublicKey, endpoints map[uuid.UUID]suppliers.PublicEndpoint) (model, line string, ok bool) {
	if k.Endpoint == uuid.Nil() {
		if v.snap == nil {
			return "", "", false
		}
		r, err := v.snap.ResolvePublic(k.Model)
		if err != nil {
			return "", "", false
		}
		model, ok = v.byCatalog[r.Model]
		return model, "", ok
	}
	e, known := endpoints[k.Endpoint]
	if !known {
		return "", "", false
	}
	if model, ok = v.byCatalog[catalog.ModelID(e.Model)]; !ok {
		return "", "", false
	}
	if v.lines[model][e.Codename] {
		line = e.Codename
	}
	return model, line, true
}

// pageClock is the windows of one answer: the current UTC day, the last whole one the usage counts up to, and the
// current hour, which the hourly windows end before.
type pageClock struct {
	today, through, hour time.Time
}

func clockAt(now time.Time) pageClock {
	today := now.UTC().Truncate(24 * time.Hour)
	return pageClock{today: today, through: today.AddDate(0, 0, -1), hour: now.UTC().Truncate(time.Hour)}
}

// age is how many days before through day is: 0 for through, -1 for today.
func (k pageClock) age(day time.Time) int { return int(k.through.Sub(day) / (24 * time.Hour)) }

// share is part over whole, absent when the whole is 0.
func share(part, whole int64) *float64 {
	if whole <= 0 {
		return nil
	}
	s := float64(part) / float64(whole)
	return &s
}

// availability is a tally of counted outcomes.
type availability struct{ counted, failed int64 }

func (a *availability) add(counted, failed int64) {
	a.counted, a.failed = a.counted+counted, a.failed+failed
}

func (a *availability) body() *consoleapi.Availability {
	if a.counted == 0 {
		return nil
	}
	return &consoleapi.Availability{Counted: a.counted, Failed: a.failed}
}

// speeds are the histograms of one model or line over a window.
type speeds struct {
	firstToken, speed, reply, generation observability.Histogram
}

func (s *speeds) add(m observability.Measure, bin int16, calls int64) {
	switch m {
	case observability.MeasureFirstToken:
		s.firstToken[bin] += calls
	case observability.MeasureSpeed:
		s.speed[bin] += calls
	case observability.MeasureReply:
		s.reply[bin] += calls
	case observability.MeasureGeneration:
		s.generation[bin] += calls
	}
}

// median is h's 50th percentile in milliseconds, absent when h is empty.
func median(h *observability.Histogram) *float64 {
	v, ok := h.Percentile(50)
	if !ok {
		return nil
	}
	f := float64(v)
	return &f
}

// medianSpeed is the speed half the timed replies reached, absent when there were none.
func medianSpeed(h *observability.Histogram) *float64 {
	v, ok := observability.SpeedPercentile(h, 50)
	if !ok {
		return nil
	}
	return &v
}

// placedDay and placedSpeed are rollup rows named by their published model and line (pageView.place).
type placedDay struct {
	observability.PublicDay
	model, line string
}

type placedSpeed struct {
	observability.PublicSpeed
	model, line string
}

// readSite reads every row of the site's days [daysFrom, daysUntil) and summed speeds [hoursFrom, hoursUntil), and
// keeps those of a published model, each placed on its model and line.
func (c consoleAPI) readSite(ctx context.Context, v pageView, daysFrom, daysUntil, hoursFrom, hoursUntil time.Time) (days []placedDay, speedRows []placedSpeed, err error) {
	err = c.db.ReadTx(ctx, pg.PlatformScope(), func(tx pg.Tx) error {
		rawDays, err := observability.ReadPublicDays(ctx, tx, v.site, daysFrom, daysUntil, nil)
		if err != nil {
			return err
		}
		rawSpeeds, err := observability.ReadPublicSpeeds(ctx, tx, v.site, hoursFrom, hoursUntil, nil, false)
		if err != nil {
			return err
		}
		endpoints, err := publicEndpoints(ctx, tx, rawDays, rawSpeeds)
		days, speedRows = v.placeAll(rawDays, rawSpeeds, endpoints)
		return err
	})
	return days, speedRows, err
}

// placeAll places the rows on their published model and line, and leaves out those of no published model.
func (v pageView) placeAll(rawDays []observability.PublicDay, rawSpeeds []observability.PublicSpeed, endpoints map[uuid.UUID]suppliers.PublicEndpoint) (days []placedDay, speedRows []placedSpeed) {
	for _, d := range rawDays {
		if model, line, ok := v.place(d.PublicKey, endpoints); ok {
			days = append(days, placedDay{d, model, line})
		}
	}
	for _, s := range rawSpeeds {
		if model, line, ok := v.place(observability.PublicKey{Endpoint: s.Endpoint}, endpoints); ok {
			speedRows = append(speedRows, placedSpeed{s, model, line})
		}
	}
	return days, speedRows
}

// publicEndpoints names the endpoints the rows hold.
func publicEndpoints(ctx context.Context, tx pg.Tx, days []observability.PublicDay, speedRows []observability.PublicSpeed) (map[uuid.UUID]suppliers.PublicEndpoint, error) {
	seen := map[uuid.UUID]bool{}
	for _, d := range days {
		seen[d.Endpoint] = true
	}
	for _, s := range speedRows {
		seen[s.Endpoint] = true
	}
	delete(seen, uuid.Nil())
	return suppliers.PublicEndpoints(ctx, tx, slices.SortedFunc(maps.Keys(seen), uuid.UUID.Compare))
}

// tally is one model's numbers for listModelStats.
type tally struct {
	today, week, month int64
	weekly             [12]int64
	axiom              availability
	speeds
	lineSpeed map[string]*observability.Histogram
}

func (t *tally) addDay(k pageClock, d observability.PublicDay) {
	age := k.age(d.Day)
	switch {
	case age < 0:
		t.today += d.Tokens
		return
	case age < 84:
		t.weekly[11-age/7] += d.Tokens
	}
	if age < 7 {
		t.week += d.Tokens
		t.axiom.add(d.Successes+d.Failures, d.Failures)
	}
	if age < 30 {
		t.month += d.Tokens
	}
}

func (t *tally) addSpeed(s placedSpeed) {
	t.add(s.Measure, s.Bin, s.Calls)
	if s.line == "" || s.Measure != observability.MeasureSpeed {
		return
	}
	if t.lineSpeed[s.line] == nil {
		t.lineSpeed[s.line] = &observability.Histogram{}
	}
	t.lineSpeed[s.line][s.Bin] += s.Calls
}

// fastestLine is the line with the highest median speed, the first codename on a tie; absent when none was timed.
func (t *tally) fastestLine() *string {
	best, bestSpeed := "", 0.0
	for _, line := range slices.Sorted(maps.Keys(t.lineSpeed)) {
		if s := medianSpeed(t.lineSpeed[line]); s != nil && (best == "" || *s > bestSpeed) {
			best, bestSpeed = line, *s
		}
	}
	if best == "" {
		return nil
	}
	return &best
}

// readModelStats reads the site's 12 weeks of days and 7 days of speeds and tallies them by model.
func (c consoleAPI) readModelStats(ctx context.Context, v pageView, k pageClock) (map[string]*tally, error) {
	days, speedRows, err := c.readSite(ctx, v, k.through.AddDate(0, 0, -83), k.today.AddDate(0, 0, 1), k.hour.Add(-7*24*time.Hour), k.hour)
	if err != nil {
		return nil, err
	}
	tallies := map[string]*tally{}
	of := func(model string) *tally {
		if tallies[model] == nil {
			tallies[model] = &tally{lineSpeed: map[string]*observability.Histogram{}}
		}
		return tallies[model]
	}
	for _, d := range days {
		of(d.model).addDay(k, d.PublicDay)
	}
	for _, s := range speedRows {
		of(s.model).addSpeed(s)
	}
	return tallies, nil
}

// modelStats is listModelStats' answer for the site at now.
func (c consoleAPI) modelStats(ctx context.Context, v pageView, now time.Time) (consoleapi.ModelStatsList, error) {
	return cached(c.pages, "stats:"+v.site.String(), now, func() (consoleapi.ModelStatsList, error) {
		k := clockAt(now)
		tallies, err := c.readModelStats(ctx, v, k)
		if err != nil {
			return consoleapi.ModelStatsList{}, err
		}
		var total int64
		for _, t := range tallies {
			total += t.week
		}
		ranked := slices.SortedFunc(maps.Keys(tallies), func(a, b string) int {
			return cmp.Or(cmp.Compare(tallies[b].week, tallies[a].week), strings.Compare(a, b))
		})
		out := consoleapi.ModelStatsList{Through: dateOf(k.through), Data: make([]consoleapi.ModelStats, 0, len(ranked))}
		if total > 0 {
			out.TotalTokensWeek = &total
		}
		for i, model := range ranked {
			out.Data = append(out.Data, statsBody(model, tallies[model], i+1, total))
		}
		return out, nil
	})
}

// statsBody writes t in the contract's shape; rank is its place by the week's tokens and total the site's week.
func statsBody(model string, t *tally, rank int, total int64) consoleapi.ModelStats {
	s := consoleapi.ModelStats{
		Model: model, Availability: t.axiom.body(), FirstTokenMsP50: median(&t.firstToken),
		TokensPerSecondP50: medianSpeed(&t.speed), GenerationMsP50: median(&t.generation), FastestLine: t.fastestLine(),
	}
	if t.today > 0 {
		s.TokensToday = &t.today
	}
	if t.week > 0 {
		s.TokensWeek, s.Rank, s.Share = &t.week, &rank, share(t.week, total)
	}
	if t.month > 0 {
		s.TokensMonth = &t.month
	}
	if t.weekly != [12]int64{} {
		weekly := t.weekly[:]
		s.WeeklyTokens = &weekly
	}
	if t.weekly[10] > 0 {
		change := float64(t.weekly[11])/float64(t.weekly[10]) - 1
		s.WeekChange = &change
	}
	return s
}

// ListModelStats answers the models pages' numbers of every published model.
func (c consoleAPI) ListModelStats(ctx context.Context, _ consoleapi.ListModelStatsRequestObject) (consoleapi.ListModelStatsResponseObject, error) {
	body, err := c.modelStats(ctx, c.pageView(ctx), time.Now())
	if err != nil {
		return nil, err
	}
	return consoleapi.ListModelStats200JSONResponse{Body: body, Headers: consoleapi.ListModelStats200ResponseHeaders{CacheControl: publicCache}}, nil
}

// dateOf is a UTC day in the contract's shape.
func dateOf(t time.Time) openapi_types.Date { return openapi_types.Date{Time: t} }
