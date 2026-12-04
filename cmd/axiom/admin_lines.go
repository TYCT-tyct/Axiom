package main

import (
	"context"
	"uuid"

	"axiom/internal/accounts"
	"axiom/internal/platform/adminapi"
	"axiom/internal/platform/pg"
	"axiom/internal/suppliers"
)

// ListFeedback reads a page of what visitors sent from the models pages, newest first.
func (a adminAPI) ListFeedback(ctx context.Context, r adminapi.ListFeedbackRequestObject) (adminapi.ListFeedbackResponseObject, error) {
	q, err := feedbackQuery(r.Params)
	if err != nil {
		return nil, err
	}
	var page []accounts.Feedback
	var more bool
	if err := a.db.ReadTx(ctx, callOf(ctx).scope, func(tx pg.Tx) (err error) {
		page, more, err = accounts.ListFeedback(ctx, tx, q)
		return err
	}); err != nil {
		return nil, err
	}
	list := adminapi.FeedbackList{Data: make([]adminapi.Feedback, len(page))}
	for i, f := range page {
		list.Data[i] = feedbackBody(f)
	}
	if more {
		next := page[len(page)-1].ID.String()
		list.NextCursor = &next
	}
	return adminapi.ListFeedback200JSONResponse(list), nil
}

// feedbackQuery reads listFeedback's filters; the cursor is the last ID of the previous page.
func feedbackQuery(p adminapi.ListFeedbackParams) (accounts.FeedbackQuery, error) {
	q := accounts.FeedbackQuery{PageSize: pageSize(p.Limit)}
	if p.SiteId != nil {
		site, err := accounts.ParseSiteID(*p.SiteId)
		if err != nil {
			return q, invalidField("site_id", "not a site ID")
		}
		q.Site = site
	}
	if p.Kind != nil {
		q.Kind = string(*p.Kind)
	}
	if p.Cursor != nil {
		before, err := uuid.Parse(*p.Cursor)
		if err != nil {
			return q, invalidField("cursor", "not a cursor this API gave out")
		}
		q.Before = before
	}
	return q, nil
}

func feedbackBody(f accounts.Feedback) adminapi.Feedback {
	body := adminapi.Feedback{Id: f.ID.String(), At: f.At, SiteId: f.Site.TypeID(), Kind: adminapi.FeedbackKind(f.Kind), Text: f.Text}
	if f.Account != (accounts.AccountID{}) {
		account := f.Account.TypeID()
		body.AccountId = &account
	}
	if f.Page != "" {
		body.Page = &f.Page
	}
	if f.Model != "" {
		body.ModelId = &f.Model
	}
	return body
}

// ListLineProfiles reads what the public pages say of every line.
func (a adminAPI) ListLineProfiles(ctx context.Context, _ adminapi.ListLineProfilesRequestObject) (adminapi.ListLineProfilesResponseObject, error) {
	list := adminapi.LineProfileList{Data: []adminapi.LineProfile{}}
	err := a.db.ReadTx(ctx, callOf(ctx).scope, func(tx pg.Tx) error {
		profiles, err := suppliers.LineProfiles(ctx, tx)
		for _, p := range profiles {
			list.Data = append(list.Data, lineProfileBody(p))
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return adminapi.ListLineProfiles200JSONResponse(list), nil
}

// SetLineProfile replaces what the public pages say of one line.
func (a adminAPI) SetLineProfile(ctx context.Context, r adminapi.SetLineProfileRequestObject) (adminapi.SetLineProfileResponseObject, error) {
	b := r.Body
	p := suppliers.LineProfile{Codename: r.Codename, Trains: string(b.TrainsOnRequests)}
	if b.Name != nil {
		p.Name = *b.Name
	}
	if b.Region != nil {
		p.Region = *b.Region
	}
	if b.RetentionDays != nil {
		days := int32(*b.RetentionDays) // #nosec G115 -- the contract bounds it to 0 to 3650
		p.RetentionDays = &days
	}
	set, replayed, err := idempotently(ctx, a.db, "setLineProfile", r.Params.IdempotencyKey, []any{r.Codename, b},
		func(tx pg.Tx) (adminapi.LineProfile, error) {
			saved, err := a.suppliers.SetLineProfile(ctx, tx, actor(ctx), p, b.Reason)
			return lineProfileBody(saved), err
		})
	if err != nil {
		return nil, err
	}
	return adminapi.SetLineProfile200JSONResponse{Body: set, Headers: adminapi.SetLineProfile200ResponseHeaders{IdempotencyReplayed: replayedHeader(replayed)}}, nil
}

func lineProfileBody(p suppliers.LineProfile) adminapi.LineProfile {
	body := adminapi.LineProfile{Codename: p.Codename, TrainsOnRequests: adminapi.LineTraining(p.Trains)}
	if p.Name != "" {
		body.Name = &p.Name
	}
	if p.Region != "" {
		body.Region = &p.Region
	}
	if p.RetentionDays != nil {
		days := int(*p.RetentionDays)
		body.RetentionDays = &days
	}
	return body
}
