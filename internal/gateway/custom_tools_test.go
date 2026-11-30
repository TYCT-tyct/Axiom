package gateway

import (
	"testing"

	"axiom/internal/protocol"
)

// TestCustomToolsAreReadOnce: the body of a Responses call is scanned for its custom tools once, however many attempts
// and hops ask, and not at all for a reply in the client's own format.
func TestCustomToolsAreReadOnce(t *testing.T) {
	t.Parallel()
	body := []byte(`{"model":"m","input":"hi","tools":[{"type":"function","name":"f"},{"type":"custom","name":"apply_patch"}]}`)
	s := &session{c: &Call{Format: protocol.Responses, Body: body}}
	if got := s.customTools(protocol.Responses); got != nil || s.customScanned {
		t.Fatalf("a same-format reply read the body: %v", got)
	}
	if got := s.customTools(protocol.Chat); len(got) != 1 || got[0] != "apply_patch" {
		t.Fatalf("custom tools %v", got)
	}
	s.c.Body = nil // a second scan would find nothing
	if got := s.customTools(protocol.Messages); len(got) != 1 || got[0] != "apply_patch" {
		t.Errorf("the next attempt scanned the body again: %v", got)
	}
}
