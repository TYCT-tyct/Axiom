package accounts

import (
	"context"
	"fmt"
	"strings"
	"time"
	"uuid"

	"axiom/internal/platform/pg"
)

// The admin's lists of users and accounts (docs/domains/accounts-admin.md), read in the caller's transaction, which
// holds the platform scope, like the rest of the admin's reads.

// UserQuery chooses the users to list, newest first. A nil Site is every site; EmailPrefix is matched literally
// against the start of the lower-cased email, and Search the same way against it or the user's name; After is the last
// user of the page before, and the zero UserID the first page. Status is empty for every user, or active, disabled (by
// an administrator) or deactivated (by the user).
type UserQuery struct {
	Site        *SiteID
	EmailPrefix string
	Search      string
	Status      string
	After       UserID
	PageSize    int
}

// UserSummary is a user as a list shows it.
type UserSummary struct {
	ID          UserID
	Account     AccountID
	Site        SiteID
	Email       string
	DisplayName string // the name of the user's own account
	Status      string
	Tier        Tier
	MFA         bool
	CreatedAt   time.Time
	// DeactivatedAt is when the user deactivated their account, nil while they have not.
	DeactivatedAt *time.Time
	// LastActiveAt is the later of the last use of a key of the user's own account and the last request of a session of
	// theirs that is not revoked; nil when there is neither.
	LastActiveAt *time.Time
	// PlatformRoles are the names of the platform roles the user holds unrevoked, in name order.
	PlatformRoles []string
}

// likeEscaper makes a prefix a literal LIKE pattern (backslash is LIKE's default escape).
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// prefixPattern is the LIKE prefix that matches s literally and without regard to case, nil for no filter.
func prefixPattern(s string) *string {
	if s == "" {
		return nil
	}
	p := likeEscaper.Replace(strings.ToLower(s))
	return &p
}

// Users lists a page of users; more tells whether users remain beyond it.
func (s *Service) Users(ctx context.Context, tx pg.Tx, q UserQuery) (users []UserSummary, more bool, err error) {
	params := ListUsersParams{PageSize: int32(q.PageSize + 1), EmailPrefix: prefixPattern(q.EmailPrefix), Search: prefixPattern(q.Search)} // #nosec G115 -- a page is at most 200
	if q.Site != nil {
		id := uuid.UUID(*q.Site)
		params.SiteID = &id
	}
	if q.Status != "" {
		params.Status = &q.Status
	}
	if q.After != (UserID{}) {
		after := uuid.UUID(q.After)
		params.After = &after
	}
	rows, err := s.queries.ListUsers(ctx, tx, params)
	if err != nil {
		return nil, false, fmt.Errorf("list the users: %w", err)
	}
	if more = len(rows) > q.PageSize; more {
		rows = rows[:q.PageSize]
	}
	users = make([]UserSummary, len(rows))
	for i, r := range rows {
		users[i] = UserSummary{
			ID: UserID(r.ID), Account: AccountID(r.AccountID), Site: SiteID(r.SiteID), Email: r.Email, Status: r.Status,
			Tier: Tier{ID: TierID(r.TierID), Name: r.TierName}, MFA: r.Mfa, CreatedAt: r.CreatedAt.Time,
			DeactivatedAt: r.DeactivatedAt, DisplayName: r.DisplayName, PlatformRoles: r.PlatformRoles,
		}
		if r.LastActiveAt.Valid {
			users[i].LastActiveAt = &r.LastActiveAt.Time
		}
	}
	return users, more, nil
}

// AccountQuery chooses the accounts to list, newest first. A nil Site is every site; Kind is empty for both kinds, or
// personal or organization; a nil Tier is every tier; Search is matched literally against the start of the lower-cased
// name or of the email of the user whose own account it is; After is the last account of the page before, and the zero
// AccountID the first page.
type AccountQuery struct {
	Site     *SiteID
	Kind     string
	Tier     *TierID
	Search   string
	After    AccountID
	PageSize int
}

// AccountSummary is an account as a list shows it, without its money, which billing keeps.
type AccountSummary struct {
	ID             AccountID
	Site           SiteID
	Name, Kind     string
	CallsSuspended bool
	Tier           Tier
	Keys, Members  int64 // keys not deleted, as the limit counts them; members of every role
	CreatedAt      time.Time
	// DeactivatedAt is when the owner deactivated the account, nil while they have not.
	DeactivatedAt *time.Time
}

// Accounts lists a page of accounts; more tells whether accounts remain beyond it.
func (s *Service) Accounts(ctx context.Context, tx pg.Tx, q AccountQuery) (accounts []AccountSummary, more bool, err error) {
	params := ListAccountsParams{PageSize: int32(q.PageSize + 1), Search: prefixPattern(q.Search)} // #nosec G115 -- a page is at most 200
	if q.Site != nil {
		id := uuid.UUID(*q.Site)
		params.SiteID = &id
	}
	if q.Kind != "" {
		params.Kind = &q.Kind
	}
	if q.Tier != nil {
		id := uuid.UUID(*q.Tier)
		params.TierID = &id
	}
	if q.After != (AccountID{}) {
		after := uuid.UUID(q.After)
		params.After = &after
	}
	rows, err := s.queries.ListAccounts(ctx, tx, params)
	if err != nil {
		return nil, false, fmt.Errorf("list the accounts: %w", err)
	}
	if more = len(rows) > q.PageSize; more {
		rows = rows[:q.PageSize]
	}
	accounts = make([]AccountSummary, len(rows))
	for i, r := range rows {
		accounts[i] = AccountSummary{
			ID: AccountID(r.ID), Site: SiteID(r.SiteID), Name: r.Name, Kind: r.Kind, CallsSuspended: r.Status == "disabled",
			Tier: Tier{ID: TierID(r.TierID), Name: r.TierName}, Keys: r.Keys, Members: r.Members, CreatedAt: r.CreatedAt.Time,
			DeactivatedAt: r.DeactivatedAt,
		}
	}
	return accounts, more, nil
}

// SiteAccount is an account with the site it is in.
type SiteAccount struct {
	Site    SiteID
	Account AccountID
}

// SiteWorkspace is a workspace with the account, and its site, that owns it.
type SiteWorkspace struct {
	SiteAccount
	ID WorkspaceID
}

// WorkspacesOf are all the workspaces of the accounts, deleted ones included, which billing sums the accounts' spending
// over, as AccountWorkspaces gives them for one, each with its owner. An account is looked for only in its own site.
func (s *Service) WorkspacesOf(ctx context.Context, tx pg.Tx, accounts []SiteAccount) ([]SiteWorkspace, error) {
	params := ListWorkspacesOfParams{Sites: make([]uuid.UUID, len(accounts)), Accounts: make([]uuid.UUID, len(accounts))}
	for i, a := range accounts {
		params.Sites[i], params.Accounts[i] = uuid.UUID(a.Site), uuid.UUID(a.Account)
	}
	rows, err := s.queries.ListWorkspacesOf(ctx, tx, params)
	if err != nil {
		return nil, fmt.Errorf("list the workspaces of accounts: %w", err)
	}
	workspaces := make([]SiteWorkspace, len(rows))
	for i, r := range rows {
		workspaces[i] = SiteWorkspace{SiteAccount{SiteID(r.SiteID), AccountID(r.AccountID)}, WorkspaceID(r.ID)}
	}
	return workspaces, nil
}
