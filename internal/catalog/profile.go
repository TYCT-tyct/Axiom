package catalog

import (
	"fmt"
	"time"
	"unicode/utf8"
)

// optional is the model data a spec may leave out (docs/domains/catalog.md「目录基线」): what a segmented reservation
// needs of the stream, and what the public pages say of the model.
type optional struct {
	speed     int64
	reasoning FormatSet
	profile   Profile
}

func parseOptional(w specJSON) (optional, error) {
	speed, reasoning, err := parseStream(w)
	if err != nil {
		return optional{}, err
	}
	profile, err := parseProfile(w)
	return optional{speed: speed, reasoning: reasoning, profile: profile}, err
}

// parseProfile reads what the public pages say of the model: a sentence in each language of 1 to 300 characters, the
// vendor's release day, and whether its weights are published. Each is optional, and absent is not false.
func parseProfile(w specJSON) (Profile, error) {
	p := Profile{OpenWeights: w.OpenWeights}
	for _, d := range []struct {
		key      string
		from, to *string
	}{{"description", w.Description, &p.Description}, {"description_zh", w.DescriptionZh, &p.DescriptionZh}} {
		if d.from == nil {
			continue
		}
		if n := utf8.RuneCountInString(*d.from); n == 0 || n > 300 {
			return Profile{}, fmt.Errorf("spec %s must be 1 to 300 characters, not %d", d.key, n)
		}
		*d.to = *d.from
	}
	if w.Released != nil {
		day, err := time.Parse(time.DateOnly, *w.Released)
		if err != nil {
			return Profile{}, fmt.Errorf("spec released must be a day written YYYY-MM-DD, not %q", *w.Released)
		}
		p.Released = day
	}
	return p, nil
}

// Profile is what the public models pages say of a model besides its limits, from its spec (docs/domains/catalog.md
// 「公开读取」). A member the spec leaves out is the zero value; OpenWeights is nil then, which is not false.
type Profile struct {
	Description   string
	DescriptionZh string
	Released      time.Time // a UTC day; zero when not known
	OpenWeights   *bool
}

// Profile is the model's public profile.
func (m Model) Profile() Profile { return m.profile }

// Modalities are what a request to the model may carry (text, image, file, audio) and what it answers with (text,
// audio, image; embedding for a model served only in a direct format such as embeddings or rerank), from its abilities
// and the items its upstream may report. No item records video, so neither list names it until one does.
func (m Model) Modalities() (inputs, outputs []string) {
	if !m.serves && m.directServes {
		return []string{"text"}, []string{"embedding"}
	}
	return m.inputs(), m.outputs()
}

func (m Model) inputs() []string {
	items, inputs := m.reportable.Items, []string{"text"}
	if m.serving.Abilities.Has(AbilityImages) || items.Has(ItemImageIn) || items.Has(ItemImageInPiece) {
		inputs = append(inputs, "image")
	}
	if m.serving.Abilities.Has(AbilityDocuments) {
		inputs = append(inputs, "file")
	}
	if items.Has(ItemAudioIn) || items.Has(ItemAudioInSecond) {
		inputs = append(inputs, "audio")
	}
	return inputs
}

func (m Model) outputs() []string {
	items, outputs := m.reportable.Items, []string{"text"}
	if items.Has(ItemAudioOut) || items.Has(ItemAudioOutSecond) {
		outputs = append(outputs, "audio")
	}
	if items.Has(ItemImageOut) || items.Has(ItemImageOutPiece) {
		outputs = append(outputs, "image")
	}
	return outputs
}

// AliasOf is the alias that names the model now, the first in byte order when several do.
func (s *Snapshot) AliasOf(id ModelID) (string, bool) {
	best := ""
	for name, target := range s.aliases {
		if target == id && (best == "" || name < best) {
			best = name
		}
	}
	return best, best != ""
}
