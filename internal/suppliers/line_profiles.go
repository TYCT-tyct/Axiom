package suppliers

import (
	"context"
	"errors"
	"fmt"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
	"axiom/internal/suppliers/internal/store"
)

// The data policies a line's terms can state about training on requests (docs/domains/suppliers.md「线路的公开资料」).
const (
	TrainsYes     = "yes"
	TrainsNo      = "no"
	TrainsUnknown = "unknown"
)

// ErrNoLine is a codename no selected group of the platform or a site has.
var ErrNoLine = errors.New("suppliers: no line has this codename")

// LineProfile is what the public pages say of a line, a selected group, besides its codename: the name and region the
// operators gave it (empty when not recorded), and the data policy its terms state. It never carries the supplier's
// name, the group's upstream name or anything else that tells where the line comes from.
type LineProfile struct {
	Codename      string
	Name, Region  string
	Trains        string // TrainsYes, TrainsNo or TrainsUnknown
	RetentionDays *int32 // nil when the terms do not say
}

// PublicEndpoint is an endpoint as the public pages name it: its line's codename and the catalog model it serves.
type PublicEndpoint struct {
	Codename string
	Model    uuid.UUID
}

// PublicEndpoints names each of endpoints by its line and model, in tx, which must hold the platform scope. An endpoint
// of an account's own key or of a group never selected, or one the table does not have, is left out of the map.
func PublicEndpoints(ctx context.Context, tx pg.Tx, endpoints []uuid.UUID) (map[uuid.UUID]PublicEndpoint, error) {
	rows, err := store.New().PublicEndpoints(ctx, tx, endpoints)
	if err != nil {
		return nil, fmt.Errorf("suppliers: read the endpoints' public names: %w", err)
	}
	out := make(map[uuid.UUID]PublicEndpoint, len(rows))
	for _, r := range rows {
		out[r.ID] = PublicEndpoint{Codename: r.Codename, Model: r.ModelID}
	}
	return out, nil
}

// ModelEndpoints reads the public endpoints of one catalog model, retired ones included, by endpoint, in tx, which must
// hold the platform scope: the rows of the model's history on the public pages.
func ModelEndpoints(ctx context.Context, tx pg.Tx, model uuid.UUID) (map[uuid.UUID]PublicEndpoint, error) {
	rows, err := store.New().ModelPublicEndpoints(ctx, tx, model)
	if err != nil {
		return nil, fmt.Errorf("suppliers: read the model's public endpoints: %w", err)
	}
	out := make(map[uuid.UUID]PublicEndpoint, len(rows))
	for _, r := range rows {
		out[r.ID] = PublicEndpoint{Codename: r.Codename, Model: model}
	}
	return out, nil
}

// LineProfiles reads the profile of every line in codename order, in tx, which must hold the platform scope.
func LineProfiles(ctx context.Context, tx pg.Tx) ([]LineProfile, error) {
	rows, err := store.New().LineProfiles(ctx, tx)
	if err != nil {
		return nil, fmt.Errorf("suppliers: read the lines' profiles: %w", err)
	}
	out := make([]LineProfile, len(rows))
	for i, r := range rows {
		out[i] = LineProfile{Codename: r.Codename, Name: r.PublicName, Region: r.Region, Trains: r.TrainsOnRequests, RetentionDays: r.RetentionDays}
	}
	return out, nil
}

// SetLineProfile replaces the profile of the line p names by its codename, in tx, which must hold the platform scope,
// and audits the change; ErrNoLine when no line has the codename. The table refuses a name or region outside 1 to 60
// characters, a policy that is none of the three, and a retention outside 0 to 3650 days.
func (*Admin) SetLineProfile(ctx context.Context, tx pg.Tx, actor audit.Actor, p LineProfile, reason string) (LineProfile, error) {
	rows, err := store.New().SetLineProfile(ctx, tx, store.SetLineProfileParams{
		Codename: p.Codename, PublicName: p.Name, Region: p.Region, TrainsOnRequests: p.Trains, RetentionDays: p.RetentionDays,
	})
	switch {
	case err != nil:
		return LineProfile{}, fmt.Errorf("suppliers: set the line's profile: %w", err)
	case len(rows) == 0:
		return LineProfile{}, ErrNoLine
	}
	detail := map[string]any{"group": rows[0].ID.String(), "codename": p.Codename, "name": p.Name, "region": p.Region, "trains": p.Trains}
	if p.RetentionDays != nil {
		detail["retention_days"] = *p.RetentionDays
	}
	if err := audit.Record(ctx, tx, audit.Event{
		Actor: actor, Action: "supplier_group.profile", Reason: reason,
		Target: audit.Target{Module: "suppliers", Kind: "supplier", ID: rows[0].SupplierID.String()}, Detail: detail,
	}); err != nil {
		return LineProfile{}, err
	}
	return p, nil
}
