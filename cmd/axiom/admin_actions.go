package main

import (
	"context"
	"uuid"

	"axiom/internal/platform/adminapi"
	"axiom/internal/platform/adminsettings"
	"axiom/internal/platform/idem"
	"axiom/internal/platform/pg"
)

// readAdminSettings reads the platform's admin switches in the platform scope.
func readAdminSettings(ctx context.Context, db *pg.DB) (s adminsettings.Settings, err error) {
	err = db.ReadTx(ctx, pg.PlatformScope(), func(tx pg.Tx) (err error) {
		s, err = adminsettings.Read(ctx, tx)
		return err
	})
	return s, err
}

// reasonRequired is the platform setting that makes an admin operation's reason mandatory.
func reasonRequired(db *pg.DB) func(context.Context) (bool, error) {
	return func(ctx context.Context) (bool, error) {
		s, err := readAdminSettings(ctx, db)
		return s.ReasonRequired, err
	}
}

// keyFinished tells whether the session's actor already made a change under the Idempotency-Key, in the call's scope.
func keyFinished(db *pg.DB) func(context.Context, uuid.UUID) (bool, error) {
	return func(ctx context.Context, key uuid.UUID) (done bool, err error) {
		err = db.ReadTx(ctx, callOf(ctx).scope, func(tx pg.Tx) (err error) {
			done, err = idem.Finished(ctx, tx, key, actor(ctx))
			return err
		})
		return done, err
	}
}

// GetAdminActionSettings tells whether admin operations must carry a reason and removals a typed name.
func (a adminAPI) GetAdminActionSettings(ctx context.Context, _ adminapi.GetAdminActionSettingsRequestObject) (adminapi.GetAdminActionSettingsResponseObject, error) {
	s, err := readAdminSettings(ctx, a.db)
	if err != nil {
		return nil, err
	}
	return adminapi.GetAdminActionSettings200JSONResponse{ReasonRequired: s.ReasonRequired, ConfirmByName: &s.ConfirmByName}, nil
}

// SetAdminActionSettings saves both switches (confirm_by_name absent is off); the guard reads the reason switch on every
// request, so it holds from the next one on every node.
func (a adminAPI) SetAdminActionSettings(ctx context.Context, r adminapi.SetAdminActionSettingsRequestObject) (adminapi.SetAdminActionSettingsResponseObject, error) {
	body, replayed, err := idempotently(ctx, a.db, "setAdminActionSettings", r.Params.IdempotencyKey, r.Body, func(tx pg.Tx) (adminapi.AdminActionSettings, error) {
		s := adminsettings.Settings{ReasonRequired: r.Body.ReasonRequired, ConfirmByName: r.Body.ConfirmByName != nil && *r.Body.ConfirmByName}
		if err := adminsettings.Save(ctx, tx, actor(ctx), s, r.Body.Reason); err != nil {
			return adminapi.AdminActionSettings{}, err
		}
		return adminapi.AdminActionSettings{ReasonRequired: s.ReasonRequired, ConfirmByName: &s.ConfirmByName}, nil
	})
	if err != nil {
		return nil, err
	}
	return adminapi.SetAdminActionSettings200JSONResponse{Body: body, Headers: adminapi.SetAdminActionSettings200ResponseHeaders{IdempotencyReplayed: replayedHeader(replayed)}}, nil
}
