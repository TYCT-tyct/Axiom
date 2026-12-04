package catalog

import (
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
)

// TestProfileFromSpec: the public pages' keys are read when present, left zero when absent, and a malformed one refuses
// the spec rather than reaching a page.
func TestProfileFromSpec(t *testing.T) {
	t.Parallel()
	open := true
	for _, tc := range []struct {
		name, spec string
		want       Profile
		err        string
	}{
		{name: "absent", spec: `{}`},
		{
			name: "every key",
			spec: `{"description":"Fast.","description_zh":"快。","released":"2026-09-29","open_weights":true}`,
			want: Profile{Description: "Fast.", DescriptionZh: "快。", Released: time.Date(2026, 9, 29, 0, 0, 0, 0, time.UTC), OpenWeights: &open},
		},
		{name: "empty description", spec: `{"description":""}`, err: "description must be 1 to 300 characters"},
		{name: "long description", spec: `{"description_zh":"` + strings.Repeat("长", 301) + `"}`, err: "description_zh must be 1 to 300 characters"},
		{name: "300 characters", spec: `{"description_zh":"` + strings.Repeat("长", 300) + `"}`, want: Profile{DescriptionZh: strings.Repeat("长", 300)}},
		{name: "release time", spec: `{"released":"2026-09-29T10:00:00Z"}`, err: "released must be a day"},
		{name: "open weights not a bool", spec: `{"open_weights":"yes"}`, err: "open_weights"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, err := parseSpec([]byte(tc.spec))
			if tc.err != "" {
				if err == nil || !strings.Contains(err.Error(), tc.err) {
					t.Fatalf("error %v, want one saying %q", err, tc.err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if diff := cmp.Diff(tc.want, s.profile); diff != "" {
				t.Errorf("(-want +got):\n%s", diff)
			}
		})
	}
}

// TestModalities: what a request may carry follows the abilities and the input items, what the model answers with the
// output items, and a model served only as vectors answers vectors.
func TestModalities(t *testing.T) {
	t.Parallel()
	const serving = `"context_length":1000,"max_output_tokens":100,"streams":true`
	for _, tc := range []struct {
		name, spec string
		in, out    []string
	}{
		{"text", `{` + serving + `,"abilities":["tools"],"items":["input","output"],"tiers":[]}`, []string{"text"}, []string{"text"}},
		{
			"reads images and files", `{` + serving + `,"abilities":["images","documents"],"items":["input","output"],"tiers":[]}`,
			[]string{"text", "image", "file"},
			[]string{"text"},
		},
		{
			"speech", `{` + serving + `,"abilities":[],"items":["audio_in_second","audio_out"],"tiers":[]}`,
			[]string{"text", "audio"},
			[]string{"text", "audio"},
		},
		{"draws", `{` + serving + `,"abilities":[],"items":["input","image_out_piece"],"tiers":[]}`, []string{"text"}, []string{"text", "image"}},
		{"vectors", `{"context_length":8000,"items":["input"],"tiers":[]}`, []string{"text"}, []string{"embedding"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m, err := modelFromRow(CatalogModel{Slug: "acme/m", Author: "acme", Status: "listed", Spec: []byte(tc.spec)})
			if err != nil {
				t.Fatal(err)
			}
			in, out := m.Modalities()
			if diff := cmp.Diff([][]string{tc.in, tc.out}, [][]string{in, out}); diff != "" {
				t.Errorf("(-want +got):\n%s", diff)
			}
		})
	}
}
