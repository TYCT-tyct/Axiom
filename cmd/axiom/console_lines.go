package main

import (
	"context"
	"errors"
	"maps"
	"math/big"
	"net/http"
	"slices"
	"strings"
	"time"
	"uuid"

	"axiom/internal/accounts"
	"axiom/internal/observability"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/pg"
	"axiom/internal/suppliers"
)

// lineTally is one line's last 7 days, or one model's on the line.
type lineTally struct {
	days   map[time.Time]*availability
	all    availability
	tokens int64
	speeds
}

func newLineTally() *lineTally { return &lineTally{days: map[time.Time]*availability{}} }

func (t *lineTally) addDay(d observability.PublicDay) {
	if t.days[d.Day] == nil {
		t.days[d.Day] = &availability{}
	}
	t.days[d.Day].add(d.Attempts, d.AttemptFailures)
	t.all.add(d.Attempts, d.AttemptFailures)
	t.tokens += d.Tokens
}

// lineTallies are each line's tallies, as a whole and by model.
type lineTallies struct {
	lines   map[string]*lineTally
	byModel map[string]map[string]*lineTally
}

// of is the tallies of line and of model on it, made the first time.
func (l lineTallies) of(line, model string) (all, one *lineTally) {
	if l.lines[line] == nil {
		l.lines[line], l.byModel[line] = newLineTally(), map[string]*lineTally{}
	}
	if l.byModel[line][model] == nil {
		l.byModel[line][model] = newLineTally()
	}
	return l.lines[line], l.byModel[line][model]
}

// tallyLines adds up the rows on a published line.
func tallyLines(days []placedDay, speedRows []placedSpeed) lineTallies {
	l := lineTallies{lines: map[string]*lineTally{}, byModel: map[string]map[string]*lineTally{}}
	for _, d := range days {
		if d.line != "" {
			all, one := l.of(d.line, d.model)
			all.addDay(d.PublicDay)
			one.addDay(d.PublicDay)
		}
	}
	for _, s := range speedRows {
		if s.line != "" {
			all, one := l.of(s.line, s.model)
			all.add(s.Measure, s.Bin, s.Calls)
			one.add(s.Measure, s.Bin, s.Calls)
		}
	}
	return l
}

// publishedLines are the models the site publishes on each codename, in ID order.
func publishedLines(v pageView) map[string][]string {
	models := map[string][]string{}
	for _, m := range v.models {
		for line := range v.lines[m.ID] {
			models[line] = append(models[line], m.ID)
		}
	}
	for _, ids := range models {
		slices.Sort(ids)
	}
	return models
}

// lineList is listLines' answer for the site at now: every codename a published model is on, with its profile and the
// 7 days ending yesterday.
func (c consoleAPI) lineList(ctx context.Context, v pageView, now time.Time) (consoleapi.LineList, error) {
	return cached(c.pages, "lines:"+v.site.String(), now, func() (consoleapi.LineList, error) {
		k := clockAt(now)
		days, speedRows, err := c.readSite(ctx, v, k.through.AddDate(0, 0, -6), k.today, k.hour.Add(-7*24*time.Hour), k.hour)
		if err != nil {
			return consoleapi.LineList{}, err
		}
		var profiles []suppliers.LineProfile
		if err := c.db.ReadTx(ctx, pg.PlatformScope(), func(tx pg.Tx) (err error) {
			profiles, err = suppliers.LineProfiles(ctx, tx)
			return err
		}); err != nil {
			return consoleapi.LineList{}, err
		}
		byCodename := map[string]suppliers.LineProfile{}
		for _, p := range profiles {
			byCodename[p.Codename] = p
		}
		tallies, models := tallyLines(days, speedRows), publishedLines(v)
		out := consoleapi.LineList{Data: []consoleapi.Line{}}
		for _, line := range slices.Sorted(maps.Keys(models)) {
			out.Data = append(out.Data, lineBody(line, byCodename[line], models[line], tallies.lines[line], tallies.byModel[line]))
		}
		return out, nil
	})
}

// lineBody writes one line in the contract's shape; t is nil for a line without calls in the window.
func lineBody(line string, p suppliers.LineProfile, models []string, t *lineTally, byModel map[string]*lineTally) consoleapi.Line {
	body := consoleapi.Line{Id: line, Name: line, Models: models, TrainsOnRequests: consoleapi.LineTrainsUnknown}
	if p.Name != "" {
		body.Name = p.Name
	}
	if p.Region != "" {
		body.Region = &p.Region
	}
	if p.Trains != "" {
		body.TrainsOnRequests = consoleapi.LineTraining(p.Trains)
	}
	if p.RetentionDays != nil {
		days := int(*p.RetentionDays)
		body.RetentionDays = &days
	}
	if t == nil {
		return body
	}
	daily := []consoleapi.DailyAvailability{}
	for _, day := range slices.SortedFunc(maps.Keys(t.days), time.Time.Compare) {
		if a := t.days[day]; a.counted > 0 {
			daily = append(daily, consoleapi.DailyAvailability{Day: dateOf(day), Counted: a.counted, Failed: a.failed})
		}
	}
	body.DailyAvailability, body.Availability = &daily, t.all.body()
	body.FirstTokenMsP50, body.TokensPerSecondP50 = median(&t.firstToken), medianSpeed(&t.speed)
	if t.tokens > 0 {
		body.TokensWeek = &t.tokens
	}
	perModel := []consoleapi.LineModelStats{}
	for _, model := range slices.Sorted(maps.Keys(byModel)) {
		m := byModel[model]
		stats := consoleapi.LineModelStats{
			Model: model, Availability: m.all.body(), FirstTokenMsP50: median(&m.firstToken), TokensPerSecondP50: medianSpeed(&m.speed),
		}
		if m.tokens > 0 {
			stats.TokensWeek = &m.tokens
		}
		perModel = append(perModel, stats)
	}
	body.ByModel = &perModel
	return body
}

// ListLines answers the lines that serve the site's published models.
func (c consoleAPI) ListLines(ctx context.Context, _ consoleapi.ListLinesRequestObject) (consoleapi.ListLinesResponseObject, error) {
	body, err := c.lineList(ctx, c.pageView(ctx), time.Now())
	if err != nil {
		return nil, err
	}
	return consoleapi.ListLines200JSONResponse{Body: body, Headers: consoleapi.ListLines200ResponseHeaders{CacheControl: publicCache}}, nil
}

// priceYear is how far back the price trend reaches.
const priceYear = 366 * 24 * time.Hour

// ListModelPriceChanges answers the model's US-dollar reference prices over the last year.
func (c consoleAPI) ListModelPriceChanges(ctx context.Context, r consoleapi.ListModelPriceChangesRequestObject) (consoleapi.ListModelPriceChangesResponseObject, error) {
	v := c.pageView(ctx)
	m, ok := v.model(r.Author, r.Name)
	if !ok {
		return nil, errNoModel
	}
	now := time.Now()
	body, err := cached(c.pages, "prices:"+m.ID, now, func() (consoleapi.ModelPriceChangeList, error) {
		prices, err := c.catalog.PriceHistory(ctx, m.Catalog, "USD", now.Add(-priceYear))
		if err != nil {
			return consoleapi.ModelPriceChangeList{}, err
		}
		out := consoleapi.ModelPriceChangeList{Data: make([]consoleapi.ModelPriceChange, len(prices))}
		for i, p := range prices {
			out.Data[i] = consoleapi.ModelPriceChange{At: p.At}
			if p.Schedule != nil {
				pricing := publicPricing(p.Schedule.View())
				out.Data[i].Pricing = &pricing
			}
		}
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	return consoleapi.ListModelPriceChanges200JSONResponse{Body: body, Headers: consoleapi.ListModelPriceChanges200ResponseHeaders{CacheControl: publicCache}}, nil
}

// ListModelSpend answers what the signed-in account spent on each published model since the month began (UTC).
// Names resolve to the model they name now; spends under names of one model add up, currency by currency.
func (c consoleAPI) ListModelSpend(ctx context.Context, _ consoleapi.ListModelSpendRequestObject) (consoleapi.ListModelSpendResponseObject, error) {
	call := callOf(ctx)
	now := time.Now().UTC()
	since := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	var rows []observability.ModelSpend
	if err := c.db.ReadTx(ctx, call.scope, func(tx pg.Tx) (err error) {
		rows, err = observability.ReadAccountSpend(ctx, tx, uuid.UUID(call.principal.AccountID()), since)
		return err
	}); err != nil {
		return nil, err
	}
	v := c.pageView(ctx)
	type key struct{ model, currency string }
	sums := map[key]*big.Int{}
	for _, r := range rows {
		model, _, ok := v.place(observability.PublicKey{Model: r.Model}, nil)
		amount, valid := new(big.Int).SetString(r.Nano, 10)
		if !ok || !valid {
			continue
		}
		k := key{model, r.Currency}
		if sums[k] == nil {
			sums[k] = new(big.Int)
		}
		sums[k].Add(sums[k], amount)
	}
	out := consoleapi.ModelSpendList{Since: since, Data: []consoleapi.ModelSpend{}}
	for _, k := range slices.SortedFunc(maps.Keys(sums), func(a, b key) int {
		return strings.Compare(a.model+"\x00"+a.currency, b.model+"\x00"+b.currency)
	}) {
		out.Data = append(out.Data, consoleapi.ModelSpend{Model: k.model, Spend: consoleapi.Money{Amount: sums[k].String(), Currency: k.currency}})
	}
	return consoleapi.ListModelSpend200JSONResponse(out), nil
}

// docEntries are the documentation pages the search lists, in the order it shows them (the design's 搜索 section).
var docEntries = []consoleapi.DocEntry{
	{
		Id: "quickstart", Path: "/docs/quickstart", Title: "Quick start", TitleZh: "快速开始",
		Summary: "Swap the Base URL and the key, and your code works.", SummaryZh: "换掉 Base URL 和 Key 就能用",
	},
	{
		Id: "api", Path: "/docs/api", Title: "API reference", TitleZh: "接口参考",
		Summary: "Chat, images, speech and embeddings.", SummaryZh: "对话、图片、语音、向量",
	},
	{
		Id: "routing-billing", Path: "/docs/routing-billing", Title: "Lines and billing", TitleZh: "线路和计费",
		Summary: "Lines switch on their own; only a successful call is billed.", SummaryZh: "自动换线路，只按成功的计费",
	},
	{
		Id: "faq", Path: "/docs/faq", Title: "FAQ", TitleZh: "常见问题",
		Summary: "Top-ups, invoices and limits.", SummaryZh: "充值、发票、限额",
	},
}

// ListDocEntries answers the search's documentation entries.
func (consoleAPI) ListDocEntries(context.Context, consoleapi.ListDocEntriesRequestObject) (consoleapi.ListDocEntriesResponseObject, error) {
	return consoleapi.ListDocEntries200JSONResponse{
		Body: consoleapi.DocEntryList{Data: slices.Clone(docEntries)}, Headers: consoleapi.ListDocEntries200ResponseHeaders{CacheControl: publicCache},
	}, nil
}

// SendFeedback stores a visitor's feedback, with the account when the request carries a session of the site, checked as
// every session write is, CSRF token included. A session that fails the check is the request's error, never an
// anonymous sender; only a request without a session is one.
func (c consoleAPI) SendFeedback(ctx context.Context, r consoleapi.SendFeedbackRequestObject) (consoleapi.SendFeedbackResponseObject, error) {
	call := callOf(ctx)
	text := strings.TrimSpace(r.Body.Text)
	if text == "" {
		return nil, &apiError{
			status: http.StatusBadRequest, code: codeInvalidRequest, message: "the request breaks the contract",
			fields: []errorField{{Pointer: "/text", Message: "write something"}},
		}
	}
	f := accounts.Feedback{Site: call.site.ID, Kind: string(r.Body.Kind), Text: text}
	if r.Body.Page != nil {
		f.Page = *r.Body.Page
	}
	if r.Body.ModelId != nil {
		f.Model = *r.Body.ModelId
	}
	p, err := c.accounts.Authenticate(ctx, call.r, call.ip)
	switch {
	case err == nil:
		f.Account = p.AccountID()
	case !errors.Is(err, accounts.ErrNoSession):
		return nil, err
	}
	if err := c.accounts.SendFeedback(ctx, f, call.ip); err != nil {
		return nil, err
	}
	return consoleapi.SendFeedback202Response{}, nil
}
