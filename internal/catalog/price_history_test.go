package catalog_test

import (
	"fmt"
	"slices"
	"testing"
	"time"
	"uuid"

	"axiom/internal/catalog"
	"axiom/internal/platform/pgtest"
)

// TestPriceHistoryOfAYear: the year's prices in one currency, oldest first, start with the one in force when the year
// began; an older one it replaced and another currency's are not listed.
func TestPriceHistoryOfAYear(t *testing.T) {
	t.Parallel()
	s := newStore(t)
	id, first := s.seed("acme/alpha", basicSpec, basic)
	rows := []uuid.UUID{first}
	for _, input := range []string{"0.0000005", "0.0000004"} {
		base := rows[len(rows)-1]
		s.must(s.c.PublishPrice(t.Context(), catalog.PublishPriceRequest{
			Op: op(), Model: id, Base: &base, Source: catalog.SourceManual, Evidence: raw(evidence),
			Schedule: raw(`{"v":1,"currency":"USD","rates":{"input":"` + input + `","output":"0.000002"}}`),
		}))
		rows = append(rows, s.head(id, "USD"))
	}
	s.must(s.c.PublishPrice(t.Context(), catalog.PublishPriceRequest{
		Op: op(), Model: id, Source: catalog.SourceManual, Schedule: raw(basicCNY), Evidence: raw(evidence),
	}))
	// The first price is three years old and the second two: the second was in force a year ago.
	for years, row := range map[int]uuid.UUID{3: rows[0], 2: rows[1]} {
		if err := pgtest.Run(t.Context(), s.database.Superuser, fmt.Sprintf(
			"UPDATE catalog.reference_price SET published_at = now() - interval '%d years' WHERE id = '%s'", years, row)); err != nil {
			t.Fatal(err)
		}
	}
	got, err := s.c.PriceHistory(t.Context(), id, "USD", time.Now().AddDate(-1, 0, 0))
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"0.0000005", "0.0000004"}; !slices.Equal(inputRates(t, got), want) {
		t.Fatalf("history %v, want %v", inputRates(t, got), want)
	}
}

// inputRates are the history's input prices, "-" for a withdrawal.
func inputRates(t *testing.T, history []catalog.PriceChange) []string {
	t.Helper()
	out := make([]string, len(history))
	for i, p := range history {
		out[i] = "-"
		if p.Schedule != nil {
			rate, ok := p.Schedule.BaseRate(catalog.ItemInput)
			if !ok {
				t.Fatalf("entry %d has no input price", i)
			}
			out[i] = rate.String()
		}
	}
	return out
}

// TestPriceHistoryShowsAWithdrawal: a price withdrawn and published again later is a gap in between, not the old price
// carried over.
func TestPriceHistoryShowsAWithdrawal(t *testing.T) {
	t.Parallel()
	s := newStore(t)
	id, first := s.seed("acme/alpha", basicSpec, basic)
	withdrawn := uuid.NewV7()
	if err := pgtest.Run(t.Context(), s.database.Superuser, fmt.Sprintf(`INSERT INTO catalog.reference_price
		(id, model_id, currency, source, supersedes) VALUES ('%s', '%s', 'USD', 'manual', '%s')`, withdrawn, uuid.UUID(id), first)); err != nil {
		t.Fatal(err)
	}
	s.must(s.c.PublishPrice(t.Context(), catalog.PublishPriceRequest{
		Op: op(), Model: id, Base: &withdrawn, Source: catalog.SourceManual, Evidence: raw(evidence),
		Schedule: raw(`{"v":1,"currency":"USD","rates":{"input":"0.000003","output":"0.000004"}}`),
	}))
	got, err := s.c.PriceHistory(t.Context(), id, "USD", time.Now().AddDate(-1, 0, 0))
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"0.000001", "-", "0.000003"}; !slices.Equal(inputRates(t, got), want) {
		t.Fatalf("history %v, want %v: the withdrawal is a gap", inputRates(t, got), want)
	}
}
