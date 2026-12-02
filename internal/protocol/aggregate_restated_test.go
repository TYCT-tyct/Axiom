package protocol_test

import (
	"encoding/json/jsontext" //nolint:depguard // the test reads tokens to see a repeated member name, which jsonx rejects before it can be shown
	"strings"
	"testing"

	"axiom/internal/protocol"
)

// TestAggregateMessagesDeltaRestatesStartMember: a member that message_delta's delta carries again, known or not,
// takes over the message_start value and is written once.
func TestAggregateMessagesDeltaRestatesStartMember(t *testing.T) {
	t.Parallel()
	start := `data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],` +
		`"model":"m","stop_reason":null,"container":null,"stop_details":null,"future":"start","usage":{"input_tokens":3}}}` + "\n\n"
	delta := `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null,` +
		`"container":{"id":"c1"},"stop_details":{"type":"x"},"future":"delta"},"usage":{"output_tokens":2}}` + "\n\n"
	p := aggregatePaths[0]
	got := aggregate(t, p.client, p.upstream, strings.NewReader(start+textBlock+delta+messageStop), protocol.NewMemory(0), settledFinal)
	if got.err != nil {
		t.Fatal(got.err)
	}
	dec := jsontext.NewDecoder(strings.NewReader(string(got.body)))
	seen := map[string]string{}
	if _, err := dec.ReadToken(); err != nil {
		t.Fatal(err)
	}
	for dec.PeekKind() != '}' {
		tok, err := dec.ReadToken()
		if err != nil {
			t.Fatal(err)
		}
		name := tok.String()
		v, err := dec.ReadValue()
		if err != nil {
			t.Fatal(err)
		}
		if _, dup := seen[name]; dup {
			t.Errorf("member %q twice in %s", name, got.body)
		}
		seen[name] = string(v)
	}
	for k, want := range map[string]string{"container": `{"id":"c1"}`, "stop_details": `{"type":"x"}`, "future": `"delta"`} {
		if seen[k] != want {
			t.Errorf("%s = %s, want %s", k, seen[k], want)
		}
	}
}
