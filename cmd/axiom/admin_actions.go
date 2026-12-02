package main

import (
	"context"
	"uuid"

	"axiom/internal/platform/adminapi"
	"axiom/internal/platform/adminsettings"
	"axiom/internal/platform/idem"
	"axiom/internal/platform/pg"
)

// reasonRequired is the platform setting that makes an admin operation's reason mandatory, read in the platform scope.
func reasonRequired(db *pg.DB) func(context.Context) (bool, error) {
	return func(ctx context.Context) (required bool, err error) {
		err = db.ReadTx(ctx, pg.PlatformScope(), func(tx pg.Tx) (err error) {
			required, err = adminsettings.ReasonRequired(ctx, tx)
			return err
		})
		return required, err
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

// GetAdminActionSettings tells whether admin operations must carry a reason.
func (a adminAPI) GetAdminActionSettings(ctx context.Context, _ adminapi.GetAdminActionSettingsRequestObject) (adminapi.GetAdminActionSettingsResponseObject, error) {
	required, err := reasonRequired(a.db)(ctx)
	if err != nil {
		return nil, err
	}
	return adminapi.GetAdminActionSettings200JSONResponse{ReasonRequired: required}, nil
}

// SetAdminActionSettings turns the requirement on or off; the guard reads it on every request, so it holds from the
// next one on every node.
func (a adminAPI) SetAdminActionSettings(ctx context.Context, r adminapi.SetAdminActionSettingsRequestObject) (adminapi.SetAdminActionSettingsResponseObject, error) {
	body, replayed, err := idempotently(ctx, a.db, "setAdminActionSettings", r.Params.IdempotencyKey, r.Body, func(tx pg.Tx) (adminapi.AdminActionSettings, error) {
		if err := adminsettings.SetReasonRequired(ctx, tx, actor(ctx), r.Body.ReasonRequired, r.Body.Reason); err != nil {
			return adminapi.AdminActionSettings{}, err
		}
		return adminapi.AdminActionSettings{ReasonRequired: r.Body.ReasonRequired}, nil
	})
	if err != nil {
		return nil, err
	}
	return adminapi.SetAdminActionSettings200JSONResponse{Body: body, Headers: adminapi.SetAdminActionSettings200ResponseHeaders{IdempotencyReplayed: replayedHeader(replayed)}}, nil
}
