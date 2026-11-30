package suppliers

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/pg"
	"axiom/internal/suppliers/internal/store"
)

// MapModel creates an alias when rev is nil, or corrects a group alias at the revision the caller read. formats declares
// call formats beyond the adapter's; nil leaves an existing declaration alone, an empty list clears it. The caller
// checks the catalog model; the supplier lock serializes revisions and their audit entries.
func (a *Admin) MapModel(ctx context.Context, tx pg.Tx, actor audit.Actor, supplier uuid.UUID, group *uuid.UUID, name string, model uuid.UUID, formats *[]string, rev *int64, reason string) (Mapping, error) {
	if err := a.lockAlias(ctx, tx, supplier, group); err != nil {
		return Mapping{}, err
	}
	q := store.New()
	rows, err := q.CurrentAlias(ctx, tx, store.CurrentAliasParams{SupplierID: supplier, SupplierGroupID: group, UpstreamName: name})
	if err != nil {
		return Mapping{}, fmt.Errorf("read the alias: %w", err)
	}
	if err := checkMappingRevision(rows, group, rev); err != nil {
		return Mapping{}, err
	}
	declared, err := declaredFormats(formats)
	if err != nil {
		return Mapping{}, err
	}
	w := &mappingWrite{
		actor: actor, reason: reason, formats: formats, declared: declared,
		m:      Mapping{Supplier: supplier, Group: group, UpstreamName: name, Model: model, Revision: 1},
		detail: map[string]any{"upstream_name": name, "model": model.String()},
	}
	if group != nil {
		w.detail["group"] = group.String()
	}
	if len(rows) == 0 {
		return a.insertMapping(ctx, tx, q, w)
	}
	return a.reviseMapping(ctx, tx, q, w, rows[0])
}

// MapPending makes a group alias for a name the group lists as waiting for a model (what PendingMappings lists of the
// PlatformOwned suppliers, the agent's), to a model the group has no name for yet, and for nothing else: the result is a new endpoint and moves no traffic that
// already flows. An alias of a name the catalog recognised or a supplier alias covers would change what that name
// means; a second name for a model the group has would take its endpoint over, since the projection keeps one endpoint
// for a group's model and prefers an alias. Both checks run under the supplier lock that MapModel takes, so no alias
// can be made between them, and they count aliases the sync has not projected yet.
func (a *Admin) MapPending(ctx context.Context, tx pg.Tx, actor audit.Actor, supplier, group uuid.UUID, name string, model uuid.UUID, reason string) (Mapping, error) {
	if err := a.lockAlias(ctx, tx, supplier, &group); err != nil {
		return Mapping{}, err
	}
	q := store.New()
	rows, err := q.PendingMappingsPage(ctx, tx, store.PendingMappingsPageParams{
		SupplierID: &supplier, GroupID: &group, UpstreamName: &name, PageSize: 1,
	})
	switch {
	case err != nil:
		return Mapping{}, fmt.Errorf("read the name: %w", err)
	case len(rows) == 0:
		return Mapping{}, ErrNotPending
	}
	taken, err := q.ModelTakenInGroup(ctx, tx, store.ModelTakenInGroupParams{SupplierID: supplier, GroupID: group, ModelID: model})
	switch {
	case err != nil:
		return Mapping{}, fmt.Errorf("read the group's names for the model: %w", err)
	case taken:
		return Mapping{}, ErrModelTaken
	}
	return a.MapModel(ctx, tx, actor, supplier, &group, name, model, nil, nil, reason)
}

// lockAlias serializes alias writes for a supplier and checks that the named group belongs to it.
func (a *Admin) lockAlias(ctx context.Context, tx pg.Tx, supplier uuid.UUID, group *uuid.UUID) error {
	if _, err := a.locked(ctx, tx, supplier); err != nil {
		return err
	}
	if group == nil {
		return nil
	}
	_, err := a.group(ctx, tx, supplier, *group)
	return err
}

// declaredFormats canonicalizes the request's declaration: nil keeps an existing declaration, an empty list clears it,
// and a name this node does not know is refused before anything is written.
func declaredFormats(formats *[]string) ([]string, error) {
	if formats == nil {
		return nil, nil
	}
	parsed, err := store.ParseFormats(*formats)
	if err != nil {
		if errors.Is(err, store.ErrUnsupportedFormat) {
			return nil, ErrUnknownFormat
		}
		return nil, err
	}
	declared, err := store.FormatNames(parsed)
	if err != nil {
		return nil, err
	}
	if len(declared) == 0 {
		return nil, nil // the column holds either no declaration or at least one format
	}
	return declared, nil
}

// mappingWrite is one MapModel call's values as they travel through the insert or revise path to the audit entry: who
// acts and why, the requested formats (nil leaves a declaration alone) with their canonical form, the mapping being
// built and the audit detail collected so far.
type mappingWrite struct {
	actor    audit.Actor
	reason   string
	formats  *[]string
	declared []string
	m        Mapping
	detail   map[string]any
}

// insertMapping writes a new alias and its audit entry.
func (a *Admin) insertMapping(ctx context.Context, tx pg.Tx, q *store.Queries, w *mappingWrite) (Mapping, error) {
	var inserted []string
	if w.formats != nil {
		inserted = w.declared
	}
	id, err := q.InsertAlias(ctx, tx, store.InsertAliasParams{SupplierID: w.m.Supplier, SupplierGroupID: w.m.Group, UpstreamName: w.m.UpstreamName, ModelID: w.m.Model, Formats: inserted})
	if err != nil {
		return Mapping{}, fmt.Errorf("write the alias: %w", err)
	}
	w.m.ID, w.m.Formats = id, inserted
	return a.finishMapping(ctx, tx, q, w, "supplier_alias.create")
}

// reviseMapping applies a formats-only change at the current revision, or appends a model revision and audits it.
func (a *Admin) reviseMapping(ctx context.Context, tx pg.Tx, q *store.Queries, w *mappingWrite, current store.CurrentAliasRow) (Mapping, error) {
	m := &w.m
	m.ID, m.Revision, m.Formats = current.ID, current.Revision, current.Formats
	changed := false
	if w.formats != nil && !slices.Equal(current.Formats, w.declared) {
		// A declaration is capability configuration, not the model mapping: it changes without a revision, but it
		// is still audited like one and raises the generation so every node reprojects it.
		if err := q.UpdateAliasFormats(ctx, tx, store.UpdateAliasFormatsParams{ID: m.ID, Formats: w.declared}); err != nil {
			return Mapping{}, fmt.Errorf("write the alias formats: %w", err)
		}
		w.detail["formats_from"], w.detail["formats_to"] = current.Formats, w.declared
		m.Formats, changed = w.declared, true
	}
	sameModel := current.ModelID == m.Model
	if sameModel && !changed {
		return *m, nil
	}
	if sameModel {
		return a.finishMapping(ctx, tx, q, w, "supplier_alias.formats")
	}
	m.Revision++
	if err := q.InsertAliasRevision(ctx, tx, store.InsertAliasRevisionParams{
		AliasID: m.ID, SupplierID: m.Supplier, Revision: m.Revision,
		PreviousModelID: current.ModelID, ModelID: m.Model, Actor: w.actor.String(), Reason: w.reason,
	}); err != nil {
		return Mapping{}, fmt.Errorf("write the alias: %w", err)
	}
	w.detail["model_from"], w.detail["model_to"] = current.ModelID.String(), m.Model.String()
	return a.finishMapping(ctx, tx, q, w, "supplier_alias.revise")
}

// finishMapping records the audit entry and the config generation bump after the row is written.
func (a *Admin) finishMapping(ctx context.Context, tx pg.Tx, q *store.Queries, w *mappingWrite, action string) (Mapping, error) {
	if w.formats != nil {
		w.detail["formats"] = w.declared
	}
	if err := a.afterMapping(ctx, tx, q, w.actor, w.m.Supplier, action, w.reason, w.detail, w.m); err != nil {
		return Mapping{}, err
	}
	return w.m, nil
}
