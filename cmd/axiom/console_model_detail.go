package main

import (
	"cmp"
	"context"
	"maps"
	"net/http"
	"slices"
	"time"
	"uuid"

	"axiom/internal/gateway"
	"axiom/internal/observability"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
	"axiom/internal/suppliers"
)

// errNoModel is a model the site does not publish.
var errNoModel = &apiError{status: http.StatusNotFound, code: codeNotFound, message: "the site publishes no such model"}

// Incidents: a line's day is one when at least incidentShare of at least incidentMin counted attempts failed
// (docs/domains/model-pages.md「汇总表」).
const (
	incidentMin   = 10
	incidentShare = 20 // one in 20, 5%
)

// modelRows are one model's rows of the rollups, each named by its line.
type modelRows struct {
	days      []observability.PublicDay
	speeds    []observability.PublicSpeed
	tokens    []observability.PublicTokens
	rescues   []observability.PublicRescue
	endpoints map[uuid.UUID]suppliers.PublicEndpoint
}

// readModelRows reads m's rows: a year of days, a week of speeds by line, the last day's tokens and a month's rescues.
// The model's endpoints pick its rows, and the zero UUID its calls no line answered, which place then keeps only when
// their name resolves to m.
func (c consoleAPI) readModelRows(ctx context.Context, v pageView, m gateway.PublicModel, k pageClock) (modelRows, error) {
	var r modelRows
	err := c.db.ReadTx(ctx, pg.PlatformScope(), func(tx pg.Tx) (err error) {
		if r.endpoints, err = suppliers.ModelEndpoints(ctx, tx, uuid.UUID(m.Catalog)); err != nil {
			return err
		}
		f := &observability.PublicFilter{Endpoints: append(slices.SortedFunc(maps.Keys(r.endpoints), uuid.UUID.Compare), uuid.Nil())}
		if r.days, err = observability.ReadPublicDays(ctx, tx, v.site, k.through.AddDate(0, 0, -365), k.today, f); err != nil {
			return err
		}
		if r.speeds, err = observability.ReadPublicSpeeds(ctx, tx, v.site, k.hour.Add(-7*24*time.Hour), k.hour, f, false); err != nil {
			return err
		}
		if r.tokens, err = observability.ReadPublicTokens(ctx, tx, v.site, k.hour.Add(-24*time.Hour), f); err != nil {
			return err
		}
		r.rescues, err = observability.ReadPublicRescues(ctx, tx, v.site, k.through.AddDate(0, 0, -29), f)
		return err
	})
	return r, err
}

// dayLine is a day of one line; the empty line is every call through Axiom.
type dayLine struct {
	day  time.Time
	line string
}

// detail tallies one model's rows for getModelStats.
type detail struct {
	usage     map[dayLine]*consoleapi.DailyUsage
	axiom     map[time.Time]*availability
	lineDays  map[dayLine]*availability
	cache     map[time.Time]*consoleapi.DailyCache
	lineSpeed map[string]*speeds
	tokens    map[string]int64 // the last 24 hours' tokens on each published line
	allTokens int64            // and on all of the model's endpoints, lines it is no longer published on included
	rescued   map[dayLine]map[string]int64
}

func newDetail() *detail {
	return &detail{
		usage: map[dayLine]*consoleapi.DailyUsage{}, axiom: map[time.Time]*availability{}, lineDays: map[dayLine]*availability{},
		cache: map[time.Time]*consoleapi.DailyCache{}, lineSpeed: map[string]*speeds{}, tokens: map[string]int64{},
		rescued: map[dayLine]map[string]int64{},
	}
}

// addDay adds a day of the model on line ("" for the calls no line answered): its usage within 30 days, its
// availability within 90 and its cache hits within the year the rows reach.
func (d *detail) addDay(k pageClock, line string, row observability.PublicDay) {
	age := k.age(row.Day)
	if age < 0 {
		return
	}
	if age < 30 && row.Requests > 0 {
		d.addUsage(dayLine{row.Day, line}, row)
	}
	if age < 90 {
		d.addAvailability(dayLine{row.Day, line}, row)
	}
	if row.CacheRateInput > 0 {
		c := d.cache[row.Day]
		if c == nil {
			c = &consoleapi.DailyCache{Day: dateOf(row.Day)}
			d.cache[row.Day] = c
		}
		c.CacheRead, c.Input = c.CacheRead+row.CacheRateRead, c.Input+row.CacheRateInput
	}
}

func (d *detail) addUsage(key dayLine, row observability.PublicDay) {
	u := d.usage[key]
	if u == nil {
		u = &consoleapi.DailyUsage{Day: dateOf(key.day), Input: new(int64), CacheRead: new(int64), CacheWrite: new(int64), Output: new(int64)}
		if key.line != "" {
			u.Line = &key.line
		}
		d.usage[key] = u
	}
	u.Requests += row.Requests
	*u.Input, *u.CacheRead, *u.CacheWrite = *u.Input+row.Input, *u.CacheRead+row.CacheRead, *u.CacheWrite+row.CacheWrite
	*u.Output += row.Output
}

// addAvailability adds the day's calls to the model's availability through Axiom, and its attempts to the line's.
func (d *detail) addAvailability(key dayLine, row observability.PublicDay) {
	if d.axiom[key.day] == nil {
		d.axiom[key.day] = &availability{}
	}
	d.axiom[key.day].add(row.Successes+row.Failures, row.Failures)
	if key.line == "" {
		return
	}
	if d.lineDays[key] == nil {
		d.lineDays[key] = &availability{}
	}
	d.lineDays[key].add(row.Attempts, row.AttemptFailures)
}

func (d *detail) addSpeed(line string, s observability.PublicSpeed) {
	if d.lineSpeed[line] == nil {
		d.lineSpeed[line] = &speeds{}
	}
	d.lineSpeed[line].add(s.Measure, s.Bin, s.Calls)
}

func (d *detail) addRescue(day time.Time, failed, rescue string, calls int64) {
	key := dayLine{day, failed}
	if d.rescued[key] == nil {
		d.rescued[key] = map[string]int64{}
	}
	d.rescued[key][rescue] += calls
}

// tallyModel adds up m's rows. A row is m's when its endpoint serves m, or, for a call no line answered, when its name
// resolves to m; speeds, tokens and rescues are only ever on a line.
func tallyModel(v pageView, m gateway.PublicModel, k pageClock, rows modelRows) *detail {
	d := newDetail()
	lineOf := func(endpoint uuid.UUID) (string, bool) {
		model, line, ok := v.place(observability.PublicKey{Endpoint: endpoint}, rows.endpoints)
		return line, ok && model == m.ID && line != ""
	}
	for _, row := range rows.days {
		if model, line, ok := v.place(row.PublicKey, rows.endpoints); ok && model == m.ID {
			d.addDay(k, line, row)
		}
	}
	for _, s := range rows.speeds {
		if line, ok := lineOf(s.Endpoint); ok {
			d.addSpeed(line, s)
		}
	}
	for _, t := range rows.tokens {
		model, line, ok := v.place(observability.PublicKey{Endpoint: t.Endpoint}, rows.endpoints)
		if !ok || model != m.ID {
			continue
		}
		d.allTokens += t.Tokens
		if line != "" {
			d.tokens[line] += t.Tokens
		}
	}
	d.addRescues(k, rows.rescues, lineOf)
	return d
}

// addRescues adds the rescues of whole days between two of the model's lines.
func (d *detail) addRescues(k pageClock, rescues []observability.PublicRescue, lineOf func(uuid.UUID) (string, bool)) {
	for _, r := range rescues {
		failed, okFailed := lineOf(r.Failed)
		rescue, okRescue := lineOf(r.Rescue)
		if okFailed && okRescue && k.age(r.Day) >= 0 {
			d.addRescue(r.Day, failed, rescue, r.Calls)
		}
	}
}

// modelDetail is getModelStats' answer for m on the site at now.
func (c consoleAPI) modelDetail(ctx context.Context, v pageView, m gateway.PublicModel, now time.Time) (consoleapi.ModelDetailStats, error) {
	k := clockAt(now)
	rows, err := c.readModelRows(ctx, v, m, k)
	if err != nil {
		return consoleapi.ModelDetailStats{}, err
	}
	out := tallyModel(v, m, k, rows).body(m, k)
	list, err := c.modelStats(ctx, v, now)
	if err != nil {
		return consoleapi.ModelDetailStats{}, err
	}
	for i := range list.Data {
		if list.Data[i].Model == m.ID {
			out.Summary = &list.Data[i]
		}
	}
	return out, nil
}

// body writes d in the contract's shape, each list in day and line order.
func (d *detail) body(m gateway.PublicModel, k pageClock) consoleapi.ModelDetailStats {
	out := consoleapi.ModelDetailStats{
		Model: m.ID, Through: dateOf(k.through), DailyUsage: []consoleapi.DailyUsage{}, Availability: []consoleapi.DailyAvailability{},
		Incidents: []consoleapi.Incident{}, Lines: []consoleapi.ModelLineStats{}, Cache: []consoleapi.DailyCache{},
	}
	byDayLine := func(a, b dayLine) int { return cmp.Or(a.day.Compare(b.day), cmp.Compare(a.line, b.line)) }
	for _, key := range slices.SortedFunc(maps.Keys(d.usage), byDayLine) {
		out.DailyUsage = append(out.DailyUsage, *d.usage[key])
	}
	all := map[dayLine]availability{}
	for day, a := range d.axiom {
		all[dayLine{day: day}] = *a
	}
	for key, a := range d.lineDays {
		all[key] = *a
	}
	for _, key := range slices.SortedFunc(maps.Keys(all), byDayLine) {
		if a := all[key]; a.counted > 0 {
			row := consoleapi.DailyAvailability{Day: dateOf(key.day), Counted: a.counted, Failed: a.failed}
			if key.line != "" {
				row.Line = &key.line
			}
			out.Availability = append(out.Availability, row)
		}
	}
	out.Incidents = d.incidents(k)
	out.Lines = d.lines(m)
	for _, day := range slices.SortedFunc(maps.Keys(d.cache), time.Time.Compare) {
		out.Cache = append(out.Cache, *d.cache[day])
	}
	return out
}

// incidents are the line days of the last 30 that failed enough, newest first, each with the line that most often
// answered the calls it failed.
func (d *detail) incidents(k pageClock) []consoleapi.Incident {
	out := []consoleapi.Incident{}
	keys := slices.SortedFunc(maps.Keys(d.lineDays), func(a, b dayLine) int {
		return cmp.Or(b.day.Compare(a.day), cmp.Compare(a.line, b.line))
	})
	for _, key := range keys {
		a := d.lineDays[key]
		if k.age(key.day) >= 30 || a.counted < incidentMin || a.failed*incidentShare < a.counted {
			continue
		}
		incident := consoleapi.Incident{Day: dateOf(key.day), Line: key.line, Counted: a.counted, Failed: a.failed}
		best, most := "", int64(0)
		for _, line := range slices.Sorted(maps.Keys(d.rescued[key])) {
			if n := d.rescued[key][line]; n > most {
				best, most = line, n
			}
		}
		if best != "" {
			incident.RescuedBy = &best
		}
		out = append(out, incident)
	}
	return out
}

// lines are each line the model is published on or that served it lately, in codename order; a line's share is of all
// the model's tokens, a line no longer published on included without being named.
func (d *detail) lines(m gateway.PublicModel) []consoleapi.ModelLineStats {
	names := map[string]bool{}
	for _, e := range m.Endpoints {
		names[e.Name] = true
	}
	for line := range d.tokens {
		names[line] = true
	}
	for line := range d.lineSpeed {
		names[line] = true
	}
	out := []consoleapi.ModelLineStats{}
	for _, line := range slices.Sorted(maps.Keys(names)) {
		body := consoleapi.ModelLineStats{Line: line}
		if s := d.lineSpeed[line]; s != nil {
			body.FirstTokenMsP50, body.TokensPerSecondP50 = median(&s.firstToken), medianSpeed(&s.speed)
			body.GenerationMsP50 = median(&s.generation)
		}
		if n := d.tokens[line]; n > 0 {
			body.Share24h = share(n, d.allTokens)
		}
		out = append(out, body)
	}
	return out
}

// GetModelStats answers one model's usage, availability, incidents and lines.
func (c consoleAPI) GetModelStats(ctx context.Context, r consoleapi.GetModelStatsRequestObject) (consoleapi.GetModelStatsResponseObject, error) {
	v := c.pageView(ctx)
	m, ok := v.model(r.Author, r.Name)
	if !ok {
		return nil, errNoModel
	}
	now := time.Now()
	body, err := cached(c.pages, "model:"+v.site.String()+":"+m.ID, now, func() (consoleapi.ModelDetailStats, error) {
		return c.modelDetail(ctx, v, m, now)
	})
	if err != nil {
		return nil, err
	}
	return consoleapi.GetModelStats200JSONResponse{Body: body, Headers: consoleapi.GetModelStats200ResponseHeaders{CacheControl: publicCache}}, nil
}

// speedWindows are the windows getModelSpeed answers, by their hours.
var speedWindows = map[consoleapi.GetModelSpeedParamsWindow]int{
	consoleapi.GetModelSpeedParamsWindowN24h: 24, consoleapi.GetModelSpeedParamsWindowN7d: 7 * 24, consoleapi.GetModelSpeedParamsWindowN30d: 30 * 24,
}

// speedMeasures name the measures as the contract does.
var speedMeasures = map[observability.Measure]consoleapi.SpeedSeriesMeasure{
	observability.MeasureFirstToken: consoleapi.FirstToken, observability.MeasureSpeed: consoleapi.TokensPerSecond,
	observability.MeasureReply: consoleapi.Reply500, observability.MeasureGeneration: consoleapi.Generation,
}

// GetModelSpeed answers one model's hourly speed percentiles over a window, by line and through Axiom.
func (c consoleAPI) GetModelSpeed(ctx context.Context, r consoleapi.GetModelSpeedRequestObject) (consoleapi.GetModelSpeedResponseObject, error) {
	window := consoleapi.GetModelSpeedParamsWindowN24h
	if r.Params.Window != nil {
		window = *r.Params.Window
	}
	hours, ok := speedWindows[window]
	if !ok {
		return nil, invalidField("window", "choose 24h, 7d or 30d")
	}
	v := c.pageView(ctx)
	m, found := v.model(r.Author, r.Name)
	if !found {
		return nil, errNoModel
	}
	now := time.Now()
	body, err := cached(c.pages, "speed:"+v.site.String()+":"+m.ID+":"+string(window), now, func() (consoleapi.ModelSpeed, error) {
		return c.modelSpeed(ctx, v, m, consoleapi.ModelSpeedWindow(window), hours, now)
	})
	if err != nil {
		return nil, err
	}
	return consoleapi.GetModelSpeed200JSONResponse{Body: body, Headers: consoleapi.GetModelSpeed200ResponseHeaders{CacheControl: publicCache}}, nil
}

// seriesKey is one series: a line, or every call when empty, and a measure.
type seriesKey struct {
	line    string
	measure observability.Measure
}

// hourly are the series' histograms by hour.
type hourly map[seriesKey]map[time.Time]*observability.Histogram

func (h hourly) add(key seriesKey, s observability.PublicSpeed) {
	if h[key] == nil {
		h[key] = map[time.Time]*observability.Histogram{}
	}
	if h[key][s.Hour] == nil {
		h[key][s.Hour] = &observability.Histogram{}
	}
	h[key][s.Hour][s.Bin] += s.Calls
}

// body writes the series in line and measure order, each hour's points in time order.
func (h hourly) body() []consoleapi.SpeedSeries {
	out := []consoleapi.SpeedSeries{}
	keys := slices.SortedFunc(maps.Keys(h), func(a, b seriesKey) int {
		return cmp.Or(cmp.Compare(a.line, b.line), cmp.Compare(a.measure, b.measure))
	})
	for _, key := range keys {
		body := consoleapi.SpeedSeries{Measure: speedMeasures[key.measure], Points: []consoleapi.SpeedPoint{}}
		if key.line != "" {
			body.Line = &key.line
		}
		for _, hour := range slices.SortedFunc(maps.Keys(h[key]), time.Time.Compare) {
			body.Points = append(body.Points, speedPoint(hour, key.measure, h[key][hour]))
		}
		out = append(out, body)
	}
	return out
}

func (c consoleAPI) modelSpeed(ctx context.Context, v pageView, m gateway.PublicModel, window consoleapi.ModelSpeedWindow, hours int, now time.Time) (consoleapi.ModelSpeed, error) {
	k := clockAt(now)
	out := consoleapi.ModelSpeed{Window: window, Since: k.hour.Add(-time.Duration(hours) * time.Hour), Until: k.hour}
	var rows []observability.PublicSpeed
	var endpoints map[uuid.UUID]suppliers.PublicEndpoint
	err := c.db.ReadTx(ctx, pg.PlatformScope(), func(tx pg.Tx) (err error) {
		if endpoints, err = suppliers.ModelEndpoints(ctx, tx, uuid.UUID(m.Catalog)); err != nil {
			return err
		}
		f := &observability.PublicFilter{Endpoints: slices.SortedFunc(maps.Keys(endpoints), uuid.UUID.Compare)}
		rows, err = observability.ReadPublicSpeeds(ctx, tx, v.site, out.Since, out.Until, f, true)
		return err
	})
	if err != nil {
		return consoleapi.ModelSpeed{}, err
	}
	series := hourly{}
	for _, s := range rows {
		model, line, ok := v.place(observability.PublicKey{Endpoint: s.Endpoint}, endpoints)
		if !ok || model != m.ID {
			continue
		}
		series.add(seriesKey{measure: s.Measure}, s)
		if line != "" {
			series.add(seriesKey{line, s.Measure}, s)
		}
	}
	out.Series = series.body()
	return out, nil
}

// speedPoint is one hour's percentiles of h; the output speed's are the speeds that share reached or exceeded.
func speedPoint(hour time.Time, measure observability.Measure, h *observability.Histogram) consoleapi.SpeedPoint {
	p := consoleapi.SpeedPoint{Hour: hour, Calls: h.Count()}
	for _, q := range []struct {
		n  int64
		to *float64
	}{{50, &p.P50}, {75, &p.P75}, {90, &p.P90}, {99, &p.P99}} {
		if measure == observability.MeasureSpeed {
			*q.to, _ = observability.SpeedPercentile(h, q.n)
			continue
		}
		v, _ := h.Percentile(q.n)
		*q.to = float64(v)
	}
	return p
}
