package audit

import (
	"maps"
	"strings"
	"testing"

	"axiom/internal/platform/pg"
)

func TestRecordDetail(t *testing.T) {
	long := strings.Repeat("名", 200)
	for _, tc := range []struct {
		label, kind, name string
		detail            map[string]any
		want              string // empty for an error
	}{
		{"trim", "model", "  Model A\t", map[string]any{"rev": 1}, `{"rev":1,"target_name":"Model A"}`},
		{"limit", "model", long + "尾", nil, `{"target_name":"` + long + `"}`},
		{"blank", "model", "  ", nil, "{}"},
		{"private", "user", "Personal", nil, "{}"},
		{"reserved", "model", "", map[string]any{"target_name": nil}, ""},
		{"reserved for user", "user", "Personal", map[string]any{"target_name": "Personal"}, ""},
	} {
		t.Run(tc.label, func(t *testing.T) {
			e := Event{Target: Target{Kind: tc.kind, Name: tc.name}, Detail: tc.detail}
			before := maps.Clone(e.Detail)
			got, err := e.encodeDetail()
			if tc.want == "" {
				if err := Record(t.Context(), pg.Tx{}, e); err == nil || !strings.Contains(err.Error(), "target_name") {
					t.Fatalf("reserved key: %v", err)
				}
			} else if err != nil || string(got) != tc.want {
				t.Fatalf("got %s, %v; want %s", got, err, tc.want)
			}
			if !maps.Equal(before, e.Detail) {
				t.Fatalf("changed caller's detail: %v", e.Detail)
			}
		})
	}
}
