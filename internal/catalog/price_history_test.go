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
	var ids []uuid.UUID
	for _, p := range got {
		ids = append(ids, p.ID)
	}
	if want := rows[1:]; !slices.Equal(ids, want) {
		t.Fatalf("history %v, want %v", ids, want)
	}
}
