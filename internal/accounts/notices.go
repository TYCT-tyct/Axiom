package accounts

import (
	"context"
	"errors"
	"net/url"
	"strconv"
	"strings"
	"time"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/page"
	"axiom/internal/platform/pg"
)

// NotificationPreferences are user-owned, with defaults resolved in code alone.
type NotificationPreferences struct {
	LowBalance    bool `json:"low_balance"`
	TopUp         bool `json:"top_up"`
	FactorChanged bool `json:"factor_changed"`
	SpendAnomaly  bool `json:"spend_anomaly"`
	NewLocation   bool `json:"new_location"`
	KeyLeak       bool `json:"key_leak"`
	KeyExpiring   bool `json:"key_expiring"`
	// InboxOff are the kinds the user keeps out of the in-app inbox; empty is every kind shown, including kinds added
	// later. It decides only what the inbox shows, never whether a notice is written or mailed.
	InboxOff   []string `json:"inbox_off"`
	Threshold  int64    `json:"-"`
	WebhookURL string   `json:"webhook_url"`
	Language   string   `json:"language"`
}

// ErrNotificationPreferences rejects an invalid threshold, language or destination.
var ErrNotificationPreferences = errors.New("accounts: invalid notification preferences")

func notificationDefaults() NotificationPreferences {
	return NotificationPreferences{LowBalance: true, TopUp: true, FactorChanged: true, SpendAnomaly: true, NewLocation: true, KeyLeak: true, KeyExpiring: true, InboxOff: []string{}, Threshold: 5_000_000_000, Language: "en"}
}

// ValidateNotificationWebhookURL validates structure; the HTTP boundary also checks egress DNS policy.
func ValidateNotificationWebhookURL(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 2048 || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || u.Opaque != "" {
		return "", ErrNotificationPreferences
	}
	return u.Hostname(), nil
}

// GetNotificationPreferences uses code defaults when the user has not saved preferences.
func GetNotificationPreferences(ctx context.Context, tx pg.Tx, user uuid.UUID) (NotificationPreferences, error) {
	p := notificationDefaults()
	err := tx.QueryRow(ctx, `SELECT low_balance,top_up,factor_changed,spend_anomaly,new_location,key_leak,key_expiring,inbox_off,threshold,webhook_url,language FROM accounts.notification_preferences WHERE user_id=$1`, user).
		Scan(&p.LowBalance, &p.TopUp, &p.FactorChanged, &p.SpendAnomaly, &p.NewLocation, &p.KeyLeak, &p.KeyExpiring, &p.InboxOff, &p.Threshold, &p.WebhookURL, &p.Language)
	if errors.Is(err, pg.ErrNoRows) {
		return p, nil
	}
	return p, err
}

// OptionalSwitches are the switches a client may leave out of an update: an omitted one means "leave it alone", not
// "set the default", because writing a value read in an earlier transaction would undo another request that changed it
// in between. A first insert with no value takes the default. InboxOff is the whole set of kinds kept out of the inbox,
// replaced when set, empty included.
type OptionalSwitches struct {
	SpendAnomaly, NewLocation, KeyLeak, KeyExpiring *bool
	InboxOff                                        *[]string
}

// SetNotificationPreferences replaces preferences in the authenticated user's tenant transaction; the switches in
// optional are written only when set.
func SetNotificationPreferences(ctx context.Context, tx pg.Tx, site, account, user uuid.UUID, p NotificationPreferences, optional OptionalSwitches) error {
	if p.Threshold < 0 || (p.Language != "en" && p.Language != "zh") {
		return ErrNotificationPreferences
	}
	if p.WebhookURL != "" {
		if _, err := ValidateNotificationWebhookURL(p.WebhookURL); err != nil {
			return err
		}
	}
	var inboxOff []string // nil is "leave it alone"; normalizeInboxOff never returns nil
	if optional.InboxOff != nil {
		var err error
		if inboxOff, err = normalizeInboxOff(*optional.InboxOff); err != nil {
			return err
		}
	}
	_, err := tx.Exec(ctx, `INSERT INTO accounts.notification_preferences(site_id,account_id,user_id,low_balance,top_up,factor_changed,spend_anomaly,new_location,key_leak,key_expiring,inbox_off,threshold,webhook_url,language)
 VALUES($1,$2,$3,$4,$5,$6,coalesce($7,true),coalesce($8,true),coalesce($9,true),coalesce($10,true),coalesce($11::text[],'{}'),$12,$13,$14) ON CONFLICT(user_id) DO UPDATE SET low_balance=$4,top_up=$5,factor_changed=$6,
 spend_anomaly=coalesce($7,accounts.notification_preferences.spend_anomaly),new_location=coalesce($8,accounts.notification_preferences.new_location),key_leak=coalesce($9,accounts.notification_preferences.key_leak),
 key_expiring=coalesce($10,accounts.notification_preferences.key_expiring),inbox_off=coalesce($11::text[],accounts.notification_preferences.inbox_off),threshold=$12,webhook_url=$13,language=$14`, site, account, user, p.LowBalance, p.TopUp, p.FactorChanged, optional.SpendAnomaly, optional.NewLocation, optional.KeyLeak, optional.KeyExpiring, inboxOff, p.Threshold, p.WebhookURL, p.Language)
	return err
}

// BalanceNotice is a committed wallet movement. ID deduplicates downstream effects.
type BalanceNotice struct {
	ID, Site, Account        uuid.UUID
	Previous, Balance, TopUp int64
}

// RecordBalanceNotices resolves active recipients and threshold crossings in one statement. A crossing is a fact about
// the wallet, so the notice is written whatever the user's email switch says; the switch is read when the notice is
// dispatched, and the inbox has its own.
func RecordBalanceNotices(ctx context.Context, tx pg.Tx, notices []BalanceNotice) error {
	if len(notices) == 0 {
		return nil
	}
	ids, sites, accounts := make([]uuid.UUID, len(notices)), make([]uuid.UUID, len(notices)), make([]uuid.UUID, len(notices))
	previous, balances, topUps := make([]int64, len(notices)), make([]int64, len(notices)), make([]int64, len(notices))
	for i, n := range notices {
		ids[i], sites[i], accounts[i] = n.ID, n.Site, n.Account
		previous[i], balances[i], topUps[i] = n.Previous, n.Balance, n.TopUp
	}
	_, err := tx.Exec(ctx, `INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value)
 SELECT n.site_id,n.account_id,u.id,n.id::text,k.kind,k.value
 FROM unnest($1::uuid[],$2::uuid[],$3::uuid[],$4::bigint[],$5::bigint[],$6::bigint[]) n(id,site_id,account_id,previous,balance,top_up)
 JOIN accounts.users u ON u.site_id=n.site_id AND u.account_id=n.account_id AND u.status='active'
 LEFT JOIN accounts.notification_preferences p ON p.user_id=u.id
 CROSS JOIN LATERAL (VALUES
 ('low_balance',n.balance,n.previous>=coalesce(p.threshold,$7) AND n.balance<coalesce(p.threshold,$7)),
 ('top_up',n.top_up,n.top_up>0)) k(kind,value,due)
 WHERE k.due ON CONFLICT(user_id,kind,source) DO NOTHING`, ids, sites, accounts, previous, balances, topUps, notificationDefaults().Threshold)
	return err
}

// Announcement is plain text. Withdrawals are terminal; the validity interval is [StartsAt, EndsAt).
type Announcement struct {
	ID       AnnouncementID `json:"id"`
	Site     uuid.UUID      `json:"site_id"`
	Title    string         `json:"title"`
	Body     string         `json:"body"`
	StartsAt time.Time      `json:"starts_at"`
	EndsAt   time.Time      `json:"ends_at"`
}

// ErrAnnouncement rejects an invalid text length or validity interval.
var ErrAnnouncement = errors.New("accounts: invalid announcement")

// PublishAnnouncement inserts immutable content; writes require platform scope.
func PublishAnnouncement(ctx context.Context, tx pg.Tx, a Announcement) error {
	if len([]rune(a.Title)) < 1 || len([]rune(a.Title)) > 200 || len([]rune(a.Body)) < 1 || len([]rune(a.Body)) > 20000 || !a.EndsAt.After(a.StartsAt) {
		return ErrAnnouncement
	}
	_, err := tx.Exec(ctx, `INSERT INTO accounts.announcements(id,site_id,title,body,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6)`, a.ID, a.Site, a.Title, a.Body, a.StartsAt, a.EndsAt)
	return err
}

// WithdrawAnnouncement makes a publication permanently inactive.
func WithdrawAnnouncement(ctx context.Context, tx pg.Tx, id AnnouncementID) error {
	tag, err := tx.Exec(ctx, `UPDATE accounts.announcements SET withdrawn_at=clock_timestamp() WHERE id=$1 AND withdrawn_at IS NULL`, id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

// AdminAnnouncement is an announcement with where it stands at the database's clock: scheduled before StartsAt,
// showing until EndsAt, ended after it, and withdrawn once taken down, whatever its interval.
type AdminAnnouncement struct {
	Announcement
	State       string
	WithdrawnAt *time.Time
}

// AnnouncementQuery is one page of every announcement, newest first by (starts_at, id). Site and State are exact and
// narrow nothing when unset; After is the last row of the previous page.
type AnnouncementQuery struct {
	Site  *uuid.UUID
	State string
	After *page.Cursor
	Limit int
}

// announcementState is the state of a row at the transaction's clock; announcementStates is each state's condition, so
// the filter and the column cannot disagree.
const announcementState = `CASE WHEN withdrawn_at IS NOT NULL THEN 'withdrawn' WHEN now() < starts_at THEN 'scheduled'
 WHEN now() < ends_at THEN 'showing' ELSE 'ended' END`

var announcementStates = map[string]string{
	"withdrawn": "withdrawn_at IS NOT NULL",
	"scheduled": "withdrawn_at IS NULL AND now() < starts_at",
	"showing":   "withdrawn_at IS NULL AND starts_at <= now() AND now() < ends_at",
	"ended":     "withdrawn_at IS NULL AND ends_at <= now()",
}

// ErrAnnouncementState is a state filter that is none of the four.
var ErrAnnouncementState = errors.New("accounts: unknown announcement state")

// ListAllAnnouncements reads one page of q in tx, which must hold the platform scope. Announcements are written by
// hand, a few a week, so the table stays small enough to sort without an index of its own.
func ListAllAnnouncements(ctx context.Context, tx pg.Tx, q AnnouncementQuery) ([]AdminAnnouncement, *page.Cursor, error) {
	var where []string
	var args []any
	arg := func(v any) string { args = append(args, v); return "$" + strconv.Itoa(len(args)) }
	if q.Site != nil {
		where = append(where, "site_id = "+arg(*q.Site))
	}
	if q.State != "" {
		cond, ok := announcementStates[q.State]
		if !ok {
			return nil, nil, ErrAnnouncementState
		}
		where = append(where, cond)
	}
	if q.After != nil {
		where = append(where, "(starts_at, id) < ("+arg(q.After.At)+", "+arg(q.After.ID)+")")
	}
	sql := `SELECT id, site_id, title, body, starts_at, ends_at, ` + announcementState + `, withdrawn_at FROM accounts.announcements`
	if len(where) > 0 {
		sql += " WHERE " + strings.Join(where, " AND ")
	}
	sql += " ORDER BY starts_at DESC, id DESC LIMIT " + arg(q.Limit+1)
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	out := make([]AdminAnnouncement, 0, q.Limit+1)
	for rows.Next() {
		var a AdminAnnouncement
		if err = rows.Scan(&a.ID, &a.Site, &a.Title, &a.Body, &a.StartsAt, &a.EndsAt, &a.State, &a.WithdrawnAt); err != nil {
			return nil, nil, err
		}
		out = append(out, a)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	var next *page.Cursor
	if len(out) > q.Limit {
		out = out[:q.Limit]
		last := out[len(out)-1]
		next = &page.Cursor{At: last.StartsAt, ID: uuid.UUID(last.ID)}
	}
	return out, next, nil
}

// NotificationPreferences reads only the signed-in user's preferences.
func (s *Service) NotificationPreferences(ctx context.Context, p Principal) (out NotificationPreferences, err error) {
	if p.user == (UserID{}) || p.Pending() || p.surface != Console {
		return out, ErrNoSession
	}
	err = s.db.ReadTx(ctx, pg.AccountScope(uuid.UUID(p.account)), func(tx pg.Tx) error { out, err = GetNotificationPreferences(ctx, tx, uuid.UUID(p.user)); return err })
	return out, err
}

// UpdateNotificationPreferences binds all tenant identifiers to the authenticated principal and returns the stored
// preferences, including the switches the request left unchanged.
func (s *Service) UpdateNotificationPreferences(ctx context.Context, p Principal, prefs NotificationPreferences, optional OptionalSwitches) (out NotificationPreferences, err error) {
	if p.user == (UserID{}) || p.Pending() || p.surface != Console {
		return out, ErrNoSession
	}
	err = s.db.Tx(ctx, pg.AccountScope(uuid.UUID(p.account)), func(tx pg.Tx) error {
		if err := SetNotificationPreferences(ctx, tx, uuid.UUID(p.site), uuid.UUID(p.account), uuid.UUID(p.user), prefs, optional); err != nil {
			return err
		}
		if out, err = GetNotificationPreferences(ctx, tx, uuid.UUID(p.user)); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Event{Actor: audit.User(uuid.UUID(p.user)), Action: "user.notification_preferences", Target: userTarget(uuid.UUID(p.site), uuid.UUID(p.account), uuid.UUID(p.user))})
	})
	return out, err
}

// Announcements uses the principal's site, never a client-selected tenant, and carries the principal's own read marks.
func (s *Service) Announcements(ctx context.Context, p Principal, now time.Time) (out []UserAnnouncement, err error) {
	if p.user == (UserID{}) || p.Pending() || p.surface != Console {
		return nil, ErrNoSession
	}
	err = s.db.ReadTx(ctx, pg.AccountScopeIn(uuid.UUID(p.site), uuid.UUID(p.account)), func(tx pg.Tx) error {
		out, err = ActiveAnnouncements(ctx, tx, uuid.UUID(p.site), uuid.UUID(p.user), now)
		return err
	})
	return out, err
}
