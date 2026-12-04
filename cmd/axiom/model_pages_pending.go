package main

import (
	"context"
	"net/http"

	"axiom/internal/platform/adminapi"
	"axiom/internal/platform/consoleapi"
)

// errPending answers the models pages' operations until their handlers land: the contract is published first so the
// pages can be built against it (internal/platform/README.md「接口约定」, 没有处理器).
var errPending = &apiError{status: http.StatusNotImplemented, code: codeNotImplemented, message: "not implemented yet"}

func (consoleAPI) ListModelStats(context.Context, consoleapi.ListModelStatsRequestObject) (consoleapi.ListModelStatsResponseObject, error) {
	return nil, errPending
}

func (consoleAPI) ListModelSpend(context.Context, consoleapi.ListModelSpendRequestObject) (consoleapi.ListModelSpendResponseObject, error) {
	return nil, errPending
}

func (consoleAPI) GetModelStats(context.Context, consoleapi.GetModelStatsRequestObject) (consoleapi.GetModelStatsResponseObject, error) {
	return nil, errPending
}

func (consoleAPI) GetModelSpeed(context.Context, consoleapi.GetModelSpeedRequestObject) (consoleapi.GetModelSpeedResponseObject, error) {
	return nil, errPending
}

func (consoleAPI) ListModelPriceChanges(context.Context, consoleapi.ListModelPriceChangesRequestObject) (consoleapi.ListModelPriceChangesResponseObject, error) {
	return nil, errPending
}

func (consoleAPI) ListLines(context.Context, consoleapi.ListLinesRequestObject) (consoleapi.ListLinesResponseObject, error) {
	return nil, errPending
}

func (consoleAPI) ListDocEntries(context.Context, consoleapi.ListDocEntriesRequestObject) (consoleapi.ListDocEntriesResponseObject, error) {
	return nil, errPending
}

func (consoleAPI) SendFeedback(context.Context, consoleapi.SendFeedbackRequestObject) (consoleapi.SendFeedbackResponseObject, error) {
	return nil, errPending
}

func (adminAPI) ListFeedback(context.Context, adminapi.ListFeedbackRequestObject) (adminapi.ListFeedbackResponseObject, error) {
	return nil, errPending
}

func (adminAPI) ListLineProfiles(context.Context, adminapi.ListLineProfilesRequestObject) (adminapi.ListLineProfilesResponseObject, error) {
	return nil, errPending
}

func (adminAPI) SetLineProfile(context.Context, adminapi.SetLineProfileRequestObject) (adminapi.SetLineProfileResponseObject, error) {
	return nil, errPending
}
