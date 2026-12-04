package suppliers

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"uuid"

	"axiom/internal/platform/pg"
)

// publicLines is a platform group and an account's own group, both selected, each with an endpoint of model, and an
// unselected platform group with an endpoint too.
func publicLines(t *testing.T, a admins, model uuid.UUID) (platformLine string, platformEndpoint, ownEndpoint, nameless uuid.UUID) {
	t.Helper()
	platform := a.connect("https://api.example.com", "ops@example.com").ID
	own := a.connect("https://own.example.com", "me@example.com").ID
	a.sql(fmt.Sprintf(`UPDATE suppliers.suppliers SET owner_scope = 'account', site_id = uuidv7(), account_id = uuidv7() WHERE id = '%s'`, own))
	shared, mine, unselected := a.group(platform, "1", true), a.group(own, "1", true), a.group(platform, "2", true)
	for _, g := range []struct{ supplier, group uuid.UUID }{{platform, shared}, {own, mine}} {
		a.sql(fmt.Sprintf(`UPDATE suppliers.supplier_groups SET selected = true, codename = 'g%s' WHERE id = '%s'`,
			strings.ReplaceAll(g.group.String(), "-", "")[24:], g.group))
	}
	platformEndpoint, ownEndpoint, nameless = uuid.NewV7(), uuid.NewV7(), uuid.NewV7()
	a.sql(fmt.Sprintf(`INSERT INTO suppliers.endpoints (id, supplier_id, supplier_group_id, model_id, upstream_name, formats) VALUES
		('%[1]s', '%[2]s', '%[3]s', '%[4]s', 'a', ARRAY['chat']), ('%[5]s', '%[6]s', '%[7]s', '%[4]s', 'b', ARRAY['chat']),
		('%[8]s', '%[2]s', '%[9]s', '%[4]s', 'c', ARRAY['chat'])`,
		platformEndpoint, platform, shared, model, ownEndpoint, own, mine, nameless, unselected))
	return "g" + strings.ReplaceAll(shared.String(), "-", "")[24:], platformEndpoint, ownEndpoint, nameless
}

// TestPublicEndpointsLeaveOutOwnKeys: the public pages name an endpoint by its group's codename and its model, never
// one of an account's own provider key or of a group that was never selected.
func TestPublicEndpointsLeaveOutOwnKeys(t *testing.T) {
	t.Parallel()
	a := newAdmins(t)
	model := uuid.NewV7()
	line, shared, own, nameless := publicLines(t, a, model)
	want := map[uuid.UUID]PublicEndpoint{shared: {Codename: line, Model: model}}
	named, err := inTx(a, func(ctx context.Context, tx pg.Tx) (map[uuid.UUID]PublicEndpoint, error) {
		return PublicEndpoints(ctx, tx, []uuid.UUID{shared, own, nameless})
	})
	refuses(t, "naming the endpoints", err, nil)
	same(t, "the named endpoints", want, named)
	ofModel, err := inTx(a, func(ctx context.Context, tx pg.Tx) (map[uuid.UUID]PublicEndpoint, error) {
		return ModelEndpoints(ctx, tx, model)
	})
	refuses(t, "the model's endpoints", err, nil)
	same(t, "the model's endpoints", want, ofModel)
}

// TestLineProfiles: a line starts with its codename and an unknown policy; a profile replaces the whole of it; a
// codename of an account's own key, or none, is no line; the table refuses a name that is too long.
func TestLineProfiles(t *testing.T) {
	t.Parallel()
	a := newAdmins(t)
	line, _, _, _ := publicLines(t, a, uuid.NewV7())
	profiles := func() []LineProfile {
		t.Helper()
		p, err := inTx(a, func(ctx context.Context, tx pg.Tx) ([]LineProfile, error) { return LineProfiles(ctx, tx) })
		refuses(t, "reading the profiles", err, nil)
		return p
	}
	same(t, "a new line", []LineProfile{{Codename: line, Trains: TrainsUnknown}}, profiles())
	set := func(p LineProfile) error {
		_, err := inTx(a, func(ctx context.Context, tx pg.Tx) (LineProfile, error) {
			return a.admin.SetLineProfile(ctx, tx, a.actor, p, "from the terms")
		})
		return err
	}
	days := int32(7)
	refuses(t, "a profile", set(LineProfile{Codename: line, Name: "Bedrock", Region: "us-east-1", Trains: TrainsNo, RetentionDays: &days}), nil)
	same(t, "the profile", []LineProfile{{Codename: line, Name: "Bedrock", Region: "us-east-1", Trains: TrainsNo, RetentionDays: &days}}, profiles())
	refuses(t, "clearing it", set(LineProfile{Codename: line, Trains: TrainsUnknown}), nil)
	same(t, "the cleared profile", []LineProfile{{Codename: line, Trains: TrainsUnknown}}, profiles())
	same(t, "the audit", "2", a.text(`SELECT count(*)::text FROM platform.audit_log WHERE action = 'supplier_group.profile'`))
	refuses(t, "an unknown codename", set(LineProfile{Codename: "gnothere0", Trains: TrainsNo}), ErrNoLine)
	if err := set(LineProfile{Codename: line, Name: strings.Repeat("n", 61), Trains: TrainsNo}); err == nil {
		t.Error("a 61-character name was stored")
	}
}
