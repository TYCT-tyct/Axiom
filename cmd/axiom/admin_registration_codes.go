package main

import (
	"context"
	"errors"

	"axiom/internal/accounts"
	"axiom/internal/platform/adminapi"
	"axiom/internal/platform/page"
	"axiom/internal/platform/pg"
)

// registrationCodeBody is an operator's code as the contract shows it; only the answer that made it carries Code.
func registrationCodeBody(c accounts.RegistrationCode) adminapi.RegistrationCode {
	body := adminapi.RegistrationCode{
		Id: c.ID.TypeID(), Prefix: c.Prefix, Note: c.Note, Uses: c.Uses, MaxUses: c.MaxUses,
		ExpiresAt: c.ExpiresAt, CreatedAt: c.CreatedAt, Revoked: c.Revoked,
	}
	if c.Code != "" {
		body.Code = new(c.Code)
	}
	return body
}

// registrationCodeRefusal names the contract's field for a value the module refused.
func registrationCodeRefusal(err error) error {
	if e, ok := errors.AsType[*accounts.SettingError](err); ok {
		return invalidField("/"+e.Field, e.Reason)
	}
	return err
}

// ListRegistrationCodes lists a site's codes, newest first, a page at a time. The rows never carry a code.
func (a adminAPI) ListRegistrationCodes(ctx context.Context, request adminapi.ListRegistrationCodesRequestObject) (adminapi.ListRegistrationCodesResponseObject, error) {
	after, err := pageCursorOf(request.Params.Cursor)
	if err != nil {
		return nil, err
	}
	size := defaultPage
	if request.Params.Limit != nil {
		size = *request.Params.Limit
	}
	var next *page.Cursor
	codes, err := siteRead(ctx, a, request.SiteId, func(ctx context.Context, tx pg.Tx, site accounts.SiteID) ([]accounts.RegistrationCode, error) {
		var codes []accounts.RegistrationCode
		var err error
		codes, next, err = a.accounts.RegistrationCodes(ctx, tx, site, after, size)
		return codes, err
	})
	if err != nil {
		return nil, err
	}
	list := adminapi.RegistrationCodeList{Data: make([]adminapi.RegistrationCode, len(codes))}
	for i, c := range codes {
		list.Data[i] = registrationCodeBody(c)
	}
	if next != nil {
		list.NextCursor = new(next.String())
	}
	return adminapi.ListRegistrationCodes200JSONResponse(list), nil
}

// CreateRegistrationCode makes a code and answers with its text, the only time it leaves the server. The stored answer
// a replay gets keeps no secret: it is the same code without its text.
func (a adminAPI) CreateRegistrationCode(ctx context.Context, request adminapi.CreateRegistrationCodeRequestObject) (adminapi.CreateRegistrationCodeResponseObject, error) {
	site, _, err := a.siteOf(request.SiteId)
	if err != nil {
		return nil, err
	}
	n := accounts.NewRegistrationCode{Note: textOf(request.Body.Note), MaxUses: request.Body.MaxUses, ExpiresAt: request.Body.ExpiresAt}
	var text string
	body, replayed, err := idempotently(ctx, a.db, "createRegistrationCode", request.Params.IdempotencyKey, []any{request.SiteId, request.Body},
		func(tx pg.Tx) (adminapi.RegistrationCode, error) {
			c, err := a.accounts.CreateRegistrationCode(ctx, tx, actor(ctx), site, n, request.Body.Reason)
			if err != nil {
				return adminapi.RegistrationCode{}, registrationCodeRefusal(err)
			}
			text = c.Code
			c.Code = ""
			return registrationCodeBody(c), nil
		})
	if err != nil {
		return nil, err
	}
	if !replayed {
		body.Code = new(text)
	}
	return adminapi.CreateRegistrationCode201JSONResponse{
		Body: body, Headers: adminapi.CreateRegistrationCode201ResponseHeaders{IdempotencyReplayed: replayedHeader(replayed)},
	}, nil
}

// RevokeRegistrationCode stops a code admitting registrations, with the audit entry's reason.
func (a adminAPI) RevokeRegistrationCode(ctx context.Context, request adminapi.RevokeRegistrationCodeRequestObject) (adminapi.RevokeRegistrationCodeResponseObject, error) {
	site, _, err := a.siteOf(request.SiteId)
	if err != nil {
		return nil, err
	}
	id, err := accounts.ParseRegistrationCodeID(request.CodeId)
	if err != nil {
		return nil, err
	}
	body, replayed, err := idempotently(ctx, a.db, "revokeRegistrationCode", request.Params.IdempotencyKey, []any{request.SiteId, request.CodeId, request.Body},
		func(tx pg.Tx) (adminapi.RegistrationCode, error) {
			c, err := a.accounts.RevokeRegistrationCode(ctx, tx, actor(ctx), site, id, request.Body.Reason)
			if err != nil {
				return adminapi.RegistrationCode{}, err
			}
			return registrationCodeBody(c), nil
		})
	if err != nil {
		return nil, err
	}
	return adminapi.RevokeRegistrationCode200JSONResponse{
		Body: body, Headers: adminapi.RevokeRegistrationCode200ResponseHeaders{IdempotencyReplayed: replayedHeader(replayed)},
	}, nil
}
