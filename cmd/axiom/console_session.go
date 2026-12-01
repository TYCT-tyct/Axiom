package main

import (
	"context"
	"errors"
	"net/http"

	"axiom/internal/accounts"
	"axiom/internal/platform/consoleapi"
)

func (c consoleAPI) sessions() sessionOps { return sessionOps{c.accounts} }

// grant is what a sign-in or a verification tells the page of the session it set.
func grant(issued accounts.Issued) consoleapi.SessionGrant {
	status := consoleapi.SessionGrantStatusSignedIn
	if issued.Pending {
		status = consoleapi.SessionGrantStatusMfaRequired
	}
	return consoleapi.SessionGrant{Status: status, CsrfToken: issued.CSRFToken}
}

// GetSite tells the sign-in and registration pages whose they are, and where a key's calls go.
func (c consoleAPI) GetSite(ctx context.Context, _ consoleapi.GetSiteRequestObject) (consoleapi.GetSiteResponseObject, error) {
	site := callOf(ctx).site
	id := site.ID.TypeID()
	response := consoleapi.Site{
		Id: &id, Name: site.Name, Currency: site.Currency.String(), KeyPrefix: site.KeyPrefix,
		Registration: consoleapi.SiteRegistration(site.Registration),
	}
	if site.APIBase != "" {
		response.ApiBaseUrl = &site.APIBase
	}
	if site.BrandColor != "" {
		response.BrandColor = &site.BrandColor
	}
	if site.LogoHash != "" {
		path := "/api/console/v1/site/logo/" + site.LogoHash
		response.LogoUrl = &path
	}
	if site.LoginDomain != "" {
		response.LoginDomain = &site.LoginDomain
	}
	if site.LoginOrigin != "" {
		response.LoginOrigin = &site.LoginOrigin
	}
	response.DocsUrl, response.StatusUrl, response.ContactUrl =
		textOrNil(site.Help.Docs), textOrNil(site.Help.Status), textOrNil(site.Help.Contact)
	passkeys, mail := site.Passkeys, c.accounts.MailEnabled()
	response.Passkeys, response.EmailDelivery = &passkeys, &mail
	providers := make([]consoleapi.OAuthProvider, 0, len(site.OAuth))
	for _, name := range accounts.ProviderNames {
		if _, ok := site.OAuth[name]; ok {
			providers = append(providers, consoleapi.OAuthProvider(name))
		}
	}
	response.OauthProviders = &providers
	response.EmailVerification = &site.RegistrationEmailVerification
	if site.Registration != "closed" && site.RegistrationHumanCheck {
		response.HumanCheck = &struct {
			Bits int `json:"bits"`
		}{Bits: site.RegistrationHumanCheckBits}
	}
	return consoleapi.GetSite200JSONResponse(response), nil
}

// GetSiteLogo serves a logo by its content hash. The hash is part of the URL, so the bytes never change under it and a
// browser may keep them for a year; an earlier logo stays at its own hash. A hash the site never served is a 404.
func (c consoleAPI) GetSiteLogo(ctx context.Context, request consoleapi.GetSiteLogoRequestObject) (consoleapi.GetSiteLogoResponseObject, error) {
	return siteLogoResponse(ctx, c.accounts, callOf(ctx).site.ID, request.Hash, consoleLogos)
}

// Register makes the user, as the site's mode and email check allow, and signs them in.
func (c consoleAPI) Register(ctx context.Context, request consoleapi.RegisterRequestObject) (consoleapi.RegisterResponseObject, error) {
	cl := callOf(ctx)
	body := request.Body
	out, err := c.accounts.Register(ctx, accounts.RegisterRequest{
		Host: cl.r.Host, Email: body.Email, Password: textOf(body.Password), InviteCode: textOf(body.InviteCode),
		EmailCode: textOf(body.EmailCode), HumanCheck: textOf(body.HumanCheck), Consent: legalVersions(body.Consent),
		ClientIP: cl.ip, UserAgent: cl.r.UserAgent(),
	})
	if errors.Is(err, accounts.ErrInvalidInvite) {
		return nil, inviteRefused()
	}
	if err != nil {
		return nil, err
	}
	cookie, err := c.sessions().cookie(cl.r.Host, out.Session)
	if err != nil {
		return nil, err
	}
	return consoleapi.Register201JSONResponse{Body: grant(out.Session), Headers: consoleapi.Register201ResponseHeaders{SetCookie: cookie}}, nil
}

// inviteRefused names the one code field, which stands for both kinds of code, so the page marks it.
func inviteRefused() *apiError {
	return &apiError{
		status: http.StatusUnprocessableEntity, code: codeInvalidInvite, message: "the invite code is not usable",
		fields: []errorField{{Pointer: "/invite_code", Message: "not a usable invite or registration code"}},
	}
}

// SendRegistrationCode mails the code a site that verifies addresses asks registration for.
func (c consoleAPI) SendRegistrationCode(ctx context.Context, request consoleapi.SendRegistrationCodeRequestObject) (consoleapi.SendRegistrationCodeResponseObject, error) {
	cl := callOf(ctx)
	body := request.Body
	language := ""
	if body.Language != nil {
		language = string(*body.Language)
	}
	if err := c.accounts.SendRegistrationCode(ctx, accounts.SendCodeRequest{
		Host: cl.r.Host, Email: body.Email, HumanCheck: textOf(body.HumanCheck), Language: language, ClientIP: cl.ip,
	}); err != nil {
		return nil, err
	}
	return consoleapi.SendRegistrationCode202Response{}, nil
}

// SignIn checks the password and sets a session, a pending one when the user has two-step verification.
func (c consoleAPI) SignIn(ctx context.Context, request consoleapi.SignInRequestObject) (consoleapi.SignInResponseObject, error) {
	issued, cookie, err := c.sessions().signIn(ctx, callOf(ctx), request.Body.Email, request.Body.Password)
	if err != nil {
		return nil, err
	}
	return consoleapi.SignIn200JSONResponse{Body: grant(issued), Headers: consoleapi.SignIn200ResponseHeaders{SetCookie: cookie}}, nil
}

// VerifyMfa turns the pending session into a verified one.
func (c consoleAPI) VerifyMfa(ctx context.Context, request consoleapi.VerifyMfaRequestObject) (consoleapi.VerifyMfaResponseObject, error) {
	issued, cookie, err := c.sessions().verify(ctx, callOf(ctx), request.Body.Code)
	if err != nil {
		return nil, err
	}
	return consoleapi.VerifyMfa200JSONResponse{Body: grant(issued), Headers: consoleapi.VerifyMfa200ResponseHeaders{SetCookie: cookie}}, nil
}

// SignOut ends the session of the cookie, whatever its level, and expires the cookie.
func (c consoleAPI) SignOut(ctx context.Context, _ consoleapi.SignOutRequestObject) (consoleapi.SignOutResponseObject, error) {
	cookie, err := c.sessions().signOut(ctx, callOf(ctx))
	if err != nil {
		return nil, err
	}
	return consoleapi.SignOut204Response{Headers: consoleapi.SignOut204ResponseHeaders{SetCookie: cookie}}, nil
}

// GetSession tells a page who is signed in, what the session may do, and its CSRF token.
func (c consoleAPI) GetSession(ctx context.Context, _ consoleapi.GetSessionRequestObject) (consoleapi.GetSessionResponseObject, error) {
	info, err := c.accounts.SessionInfo(ctx, callOf(ctx).principal)
	if err != nil {
		return nil, err
	}
	session := consoleapi.Session{
		Account: info.Account.TypeID(), CsrfToken: info.CSRFToken, ExpiresAt: info.ExpiresAt,
		Level: consoleapi.SessionLevel(info.Level), MfaEnabled: info.MFAEnabled, TotpEnabled: &info.TOTP,
		Permissions: info.Permissions,
	}
	// What the account is doing is for a session that passed every factor: a password alone learns nothing of it.
	if !callOf(ctx).principal.Pending() {
		session.CallsPaused = &info.CallsPaused
		if !info.LatestAnnouncement.IsZero() {
			session.LatestAnnouncementAt = &info.LatestAnnouncement
		}
	}
	session.User.Id, session.User.Email, session.User.InviteCode = info.User.TypeID(), info.Email, info.InviteCode
	pending, err := c.accounts.PendingLegalDocuments(ctx, callOf(ctx).principal)
	if err != nil {
		return nil, err
	}
	session.Consent = &consoleapi.SessionConsent{Required: legalVersionList(pending)}
	return consoleapi.GetSession200JSONResponse(session), nil
}

// BeginTotpSetup makes a TOTP secret; nothing is kept until it is confirmed.
func (c consoleAPI) BeginTotpSetup(ctx context.Context, _ consoleapi.BeginTotpSetupRequestObject) (consoleapi.BeginTotpSetupResponseObject, error) {
	secret, uri := c.accounts.BeginTOTP(callOf(ctx).principal)
	return consoleapi.BeginTotpSetup200JSONResponse{Secret: secret, Uri: uri}, nil
}

// ConfirmTotpSetup turns on two-step verification with the secret the user proved.
func (c consoleAPI) ConfirmTotpSetup(ctx context.Context, request consoleapi.ConfirmTotpSetupRequestObject) (consoleapi.ConfirmTotpSetupResponseObject, error) {
	f, err := c.sessions().confirmTOTP(ctx, callOf(ctx), request.Body.Secret, request.Body.Password, request.Body.Code)
	if err != nil {
		return nil, err
	}
	return consoleapi.ConfirmTotpSetup200JSONResponse{
		Body: consoleapi.FactorChange{CsrfToken: f.csrf, RecoveryCodes: f.codes}, Headers: consoleapi.ConfirmTotpSetup200ResponseHeaders{SetCookie: f.cookie},
	}, nil
}

// RegenerateRecoveryCodes replaces the recovery codes; the old ones and the user's other sessions end.
func (c consoleAPI) RegenerateRecoveryCodes(ctx context.Context, request consoleapi.RegenerateRecoveryCodesRequestObject) (consoleapi.RegenerateRecoveryCodesResponseObject, error) {
	f, err := c.sessions().regenerateCodes(ctx, callOf(ctx), request.Body.Code)
	if err != nil {
		return nil, err
	}
	return consoleapi.RegenerateRecoveryCodes200JSONResponse{
		Body: consoleapi.FactorChange{CsrfToken: f.csrf, RecoveryCodes: f.codes}, Headers: consoleapi.RegenerateRecoveryCodes200ResponseHeaders{SetCookie: f.cookie},
	}, nil
}

// TakeRecoveryCodes reads and clears the codes a provider link left on this session: the link's answer was a redirect,
// so this is where the console gets them, once.
func (c consoleAPI) TakeRecoveryCodes(ctx context.Context, _ consoleapi.TakeRecoveryCodesRequestObject) (consoleapi.TakeRecoveryCodesResponseObject, error) {
	codes, err := c.accounts.TakePendingRecoveryCodes(ctx, callOf(ctx).r, callOf(ctx).principal)
	if err != nil {
		return nil, err
	}
	return consoleapi.TakeRecoveryCodes200JSONResponse{RecoveryCodes: codes}, nil
}

// ReplaceTotp replaces the second factor with proof of the current one; the old secret, old recovery codes and the
// user's other sessions end.
func (c consoleAPI) ReplaceTotp(ctx context.Context, request consoleapi.ReplaceTotpRequestObject) (consoleapi.ReplaceTotpResponseObject, error) {
	f, err := c.sessions().replaceTOTP(ctx, callOf(ctx), request.Body.Secret, request.Body.CurrentCode, request.Body.Code)
	if err != nil {
		return nil, err
	}
	return consoleapi.ReplaceTotp200JSONResponse{
		Body: consoleapi.FactorChange{CsrfToken: f.csrf, RecoveryCodes: f.codes}, Headers: consoleapi.ReplaceTotp200ResponseHeaders{SetCookie: f.cookie},
	}, nil
}

// ListSessions tells the page which devices are signed in and marks this one.
func (c consoleAPI) ListSessions(ctx context.Context, _ consoleapi.ListSessionsRequestObject) (consoleapi.ListSessionsResponseObject, error) {
	devices, err := c.accounts.Sessions(ctx, callOf(ctx).principal)
	if err != nil {
		return nil, err
	}
	return consoleapi.ListSessions200JSONResponse(sessionList(devices, c.accounts.PlaceAttribution())), nil
}

// sessionList is the devices as the page gets them, with the location database's credit when a place is shown.
func sessionList(devices []accounts.SessionDevice, attribution string) consoleapi.SessionList {
	sessions := make([]consoleapi.SessionDevice, 0, len(devices))
	shown := false
	for _, device := range devices {
		sessions = append(sessions, sessionDevice(device))
		shown = shown || device.Place.Known()
	}
	list := consoleapi.SessionList{Sessions: &sessions}
	if shown && attribution != "" {
		list.LocationSource = &attribution
	}
	return list
}

// sessionDevice is one device as the page gets it: the grouped network, never the address behind it, and the place
// only when the node's database knows it.
func sessionDevice(device accounts.SessionDevice) consoleapi.SessionDevice {
	id, current, createdAt, lastSeenAt, ipGroup, client := device.ID.TypeID(), device.Current, device.CreatedAt, device.LastSeenAt, device.IPGroup, device.Client
	out := consoleapi.SessionDevice{Id: &id, Current: &current, CreatedAt: &createdAt, LastSeenAt: &lastSeenAt, IpGroup: &ipGroup, Client: &client}
	if device.Place.Known() {
		zh, en := device.Place.Label("zh"), device.Place.Label("en")
		out.Location = &struct {
			En *string `json:"en,omitempty"`
			Zh *string `json:"zh,omitempty"`
		}{En: &en, Zh: &zh}
	}
	return out
}

// RevokeSession ends one other console session; a malformed or unknown ID is the same 404.
func (c consoleAPI) RevokeSession(ctx context.Context, request consoleapi.RevokeSessionRequestObject) (consoleapi.RevokeSessionResponseObject, error) {
	id, err := accounts.ParseSessionID(request.SessionId)
	if err != nil {
		return nil, accounts.ErrNotFound
	}
	if err := c.accounts.RevokeSession(ctx, callOf(ctx).principal, id); err != nil {
		return nil, err
	}
	return consoleapi.RevokeSession204Response{}, nil
}

// RevokeOtherSessions ends every other console session and says how many, leaving this one signed in.
func (c consoleAPI) RevokeOtherSessions(ctx context.Context, _ consoleapi.RevokeOtherSessionsRequestObject) (consoleapi.RevokeOtherSessionsResponseObject, error) {
	revoked, err := c.accounts.RevokeOtherSessions(ctx, callOf(ctx).principal)
	if err != nil {
		return nil, err
	}
	return consoleapi.RevokeOtherSessions200JSONResponse(consoleapi.SessionRevocation{Revoked: &revoked}), nil
}
