package observability

import (
	"context"
	"fmt"
	"time"
	"uuid"

	"axiom/internal/platform/pg"
)

// The models pages' rollups (docs/domains/model-pages.md「汇总表」): what each site's calls did, by the endpoint
// of the line that answered, which names the model it served, or by the model name the client wrote when no line did.
// The readers below take the site and a bounded window and read only these tables, in a transaction that holds the
// platform scope; the caller names the lines and models.

// PublicKey is a rollup row's line endpoint, or, when that is the zero UUID, the model name the client wrote for a call
// no line answered (Model is empty otherwise).
type PublicKey struct {
	Model    string
	Endpoint uuid.UUID
}

// PublicFilter narrows a read to some endpoints' rows, such as one model's; the zero UUID among them picks the calls no
// line answered, whatever name they were written under. A nil filter reads every row of the site.
type PublicFilter struct {
	Endpoints []uuid.UUID
}

// endpoints is f as a query argument: NULL for a nil filter.
func (f *PublicFilter) endpoints() any {
	if f == nil {
		return nil
	}
	return append([]uuid.UUID{}, f.Endpoints...)
}

// PublicDay is a UTC day of one key: the calls its line answered last, with their tokens, and the counted attempts on
// the line. A call or attempt is counted when it succeeded or failed on the supplier's side; a call the client left is
// in Requests alone. Input, CacheRead, CacheWrite and Output add up to Tokens.
type PublicDay struct {
	Day time.Time
	PublicKey
	Requests, Successes, Failures                int64
	Tokens, Input, CacheRead, CacheWrite, Output int64
	CacheRateRead, CacheRateInput                int64 // cache reads and physical input of the calls that reported both
	Attempts, AttemptFailures                    int64
}

// Measure is what a speed histogram counts.
type Measure int16

// The measures, as public_speed_hourly numbers them.
const (
	MeasureFirstToken Measure = 1 + iota // milliseconds to the first content, of calls that streamed
	MeasureSpeed                         // hundredths of an output token a second, of timed replies
	MeasureReply                         // milliseconds to the first content plus 500 tokens at the reply's speed
	MeasureGeneration                    // milliseconds of a successful call that streamed nothing
)

// PublicSpeed is the calls of one endpoint, hour (zero when read over the whole window), measure and latency bin.
type PublicSpeed struct {
	Hour     time.Time
	Endpoint uuid.UUID
	Measure  Measure
	Bin      int16
	Calls    int64
}

// PublicTokens is the tokens one endpoint answered over a window.
type PublicTokens struct {
	Endpoint uuid.UUID
	Tokens   int64
}

// PublicRescue is the calls of one day that succeeded on Rescue after an attempt on Failed failed.
type PublicRescue struct {
	Day            time.Time
	Failed, Rescue uuid.UUID
	Calls          int64
}

// SpeedPercentile is h's output speed, in tokens a second, that n percent of the timed replies reached or exceeded, as
// OpenRouter's throughput percentiles: the bins count hundredths, and the speed pN is the (100-N)th lowest.
func SpeedPercentile(h *Histogram, n int64) (float64, bool) {
	v, ok := h.Percentile(max(100-n, 1))
	return float64(v) / 100, ok
}

// ReadPublicDays reads the days [since, until) of site's rows that f picks.
func ReadPublicDays(ctx context.Context, tx pg.Tx, site uuid.UUID, since, until time.Time, f *PublicFilter) ([]PublicDay, error) {
	endpoints := f.endpoints()
	rows, err := tx.Query(ctx, `SELECT day, model, endpoint_id, requests, successes, failures, tokens::bigint, input::bigint,
 cache_read::bigint, cache_write::bigint, output::bigint, cache_rate_read::bigint, cache_rate_input::bigint, attempts, attempt_failures
 FROM observability.public_daily
 WHERE site_id = $1 AND day >= $2::date AND day < $3::date
 AND ($4::uuid[] IS NULL OR endpoint_id = ANY($4))`,
		site, since, until, endpoints)
	if err != nil {
		return nil, fmt.Errorf("observability: read the public days: %w", err)
	}
	defer rows.Close()
	var out []PublicDay
	for rows.Next() {
		var d PublicDay
		if err := rows.Scan(&d.Day, &d.Model, &d.Endpoint, &d.Requests, &d.Successes, &d.Failures, &d.Tokens, &d.Input,
			&d.CacheRead, &d.CacheWrite, &d.Output, &d.CacheRateRead, &d.CacheRateInput, &d.Attempts, &d.AttemptFailures); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// ReadPublicSpeeds reads the speed histograms of the hours [since, until) of site's endpoints that f picks, by hour or
// summed over the window.
func ReadPublicSpeeds(ctx context.Context, tx pg.Tx, site uuid.UUID, since, until time.Time, f *PublicFilter, byHour bool) ([]PublicSpeed, error) {
	endpoints := f.endpoints()
	rows, err := tx.Query(ctx, `SELECT CASE WHEN $5 THEN hour ELSE '0001-01-01T00:00:00Z'::timestamptz END, endpoint_id,
 measure, bin, sum(calls)::bigint
 FROM observability.public_speed_hourly
 WHERE site_id = $1 AND hour >= $2 AND hour < $3 AND ($4::uuid[] IS NULL OR endpoint_id = ANY($4))
 GROUP BY 1, 2, 3, 4`, site, since, until, endpoints, byHour)
	if err != nil {
		return nil, fmt.Errorf("observability: read the public speeds: %w", err)
	}
	defer rows.Close()
	var out []PublicSpeed
	for rows.Next() {
		var s PublicSpeed
		if err := rows.Scan(&s.Hour, &s.Endpoint, &s.Measure, &s.Bin, &s.Calls); err != nil {
			return nil, err
		}
		if !byHour {
			s.Hour = time.Time{}
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// ReadPublicTokens reads the tokens of the hours from since of site's endpoints that f picks.
func ReadPublicTokens(ctx context.Context, tx pg.Tx, site uuid.UUID, since time.Time, f *PublicFilter) ([]PublicTokens, error) {
	endpoints := f.endpoints()
	rows, err := tx.Query(ctx, `SELECT endpoint_id, sum(tokens)::bigint FROM observability.public_tokens_hourly
 WHERE site_id = $1 AND hour >= $2 AND ($3::uuid[] IS NULL OR endpoint_id = ANY($3)) GROUP BY 1`, site, since, endpoints)
	if err != nil {
		return nil, fmt.Errorf("observability: read the public tokens: %w", err)
	}
	defer rows.Close()
	var out []PublicTokens
	for rows.Next() {
		var t PublicTokens
		if err := rows.Scan(&t.Endpoint, &t.Tokens); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// ReadPublicRescues reads the rescues of the days from since of site whose failed endpoint f picks.
func ReadPublicRescues(ctx context.Context, tx pg.Tx, site uuid.UUID, since time.Time, f *PublicFilter) ([]PublicRescue, error) {
	endpoints := f.endpoints()
	rows, err := tx.Query(ctx, `SELECT day, failed_endpoint, rescue_endpoint, calls FROM observability.public_rescues
 WHERE site_id = $1 AND day >= $2::date AND ($3::uuid[] IS NULL OR failed_endpoint = ANY($3))`, site, since, endpoints)
	if err != nil {
		return nil, fmt.Errorf("observability: read the public rescues: %w", err)
	}
	defer rows.Close()
	var out []PublicRescue
	for rows.Next() {
		var r PublicRescue
		if err := rows.Scan(&r.Day, &r.Failed, &r.Rescue, &r.Calls); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ModelSpend is what an account spent under one model name in one currency, in billionths, as decimal text: a sum can
// be wider than 64 bits.
type ModelSpend struct {
	Model, Currency, Nano string
}

// ReadAccountSpend reads the account's spend since since, by model name and currency, from the hourly usage rollup, in
// tx, which must hold the account's scope: every name it called successfully, a free one at zero, and every name it was
// charged for, a failed call that delivered content among them (docs/domains/billing.md). A pending call is not in the
// rollup (README.md「写入」).
func ReadAccountSpend(ctx context.Context, tx pg.Tx, account uuid.UUID, since time.Time) ([]ModelSpend, error) {
	rows, err := tx.Query(ctx, `SELECT model, currency, sum(spend)::text FROM observability.usage_hourly
 WHERE account_id = $1 AND hour >= $2 GROUP BY 1, 2 HAVING sum(successes) > 0 OR sum(spend) > 0`, account, since)
	if err != nil {
		return nil, fmt.Errorf("observability: read the account's spend: %w", err)
	}
	defer rows.Close()
	var out []ModelSpend
	for rows.Next() {
		var s ModelSpend
		if err := rows.Scan(&s.Model, &s.Currency, &s.Nano); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}
