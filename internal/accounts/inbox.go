package accounts

import (
	"context"
	"regexp"
	"slices"
	"strconv"
	"time"
	"uuid"

	"axiom/internal/platform/iplocation"
	"axiom/internal/platform/page"
	"axiom/internal/platform/pg"
)

// unreadCap bounds the unread counts: a client shows "99+", so counting further would only cost the database.
const unreadCap = 100

// InboxNotice is one of the user's notices as the inbox shows it. Kind is not checked against a list: a kind a later
// unit adds is shown the way it is stored.
type InboxNotice struct {
	ID   NoticeID
	Kind string
	// Source is what the notice is about, as its writer recorded it: the incident or session it came from, or for a key
	// notice the key's ID and the date it was raised for. It lets a page find the thing the notice is about.
	Source string
	Value  string
	Detail string
	// Place is where a new-location notice's network is, resolved by Service.Inbox, which empties Detail (the network
	// itself) for that kind. Other kinds have none.
	Place  iplocation.Place
	At     time.Time
	ReadAt *time.Time
}

// InboxQuery is one page of a user's notices, newest first by (at, id). Kinds narrows to those kinds when not empty;
// After is the last row of the previous page.
type InboxQuery struct {
	Unread bool
	Kinds  []string
	After  *page.Cursor
	Limit  int
}

// inboxVisible selects the user's notices ($1) of the kinds the user keeps in the inbox. The inbox switch decides
// only what is shown: whether the notice is mailed is the email switch's, read when it is dispatched.
const inboxVisible = ` FROM accounts.user_notices n LEFT JOIN accounts.notification_preferences p ON p.user_id=n.user_id
 WHERE n.user_id=$1 AND NOT (n.kind = ANY(coalesce(p.inbox_off,'{}')))`

// ListInbox reads one page of the user's own notices. The user is the caller's, taken from the session, never from the
// request.
func ListInbox(ctx context.Context, tx pg.Tx, user uuid.UUID, q InboxQuery) ([]InboxNotice, *page.Cursor, error) {
	sql, args := `SELECT n.id,n.kind,n.source,n.value::text,n.detail,n.at,n.read_at`+inboxVisible, []any{user}
	arg := func(v any) string { args = append(args, v); return "$" + strconv.Itoa(len(args)) }
	if q.Unread {
		sql += " AND n.read_at IS NULL"
	}
	if len(q.Kinds) > 0 {
		sql += " AND n.kind = ANY(" + arg(q.Kinds) + ")"
	}
	if q.After != nil {
		sql += " AND (n.at, n.id) < (" + arg(q.After.At) + ", " + arg(q.After.ID) + ")"
	}
	sql += " ORDER BY n.at DESC, n.id DESC LIMIT " + arg(q.Limit+1)
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	out := make([]InboxNotice, 0, q.Limit+1)
	for rows.Next() {
		var n InboxNotice
		var id uuid.UUID
		if err = rows.Scan(&id, &n.Kind, &n.Source, &n.Value, &n.Detail, &n.At, &n.ReadAt); err != nil {
			return nil, nil, err
		}
		n.ID = NoticeID(id)
		out = append(out, n)
	}
	if err = rows.Err(); err != nil {
		return nil, nil, err
	}
	var next *page.Cursor
	if len(out) > q.Limit {
		out = out[:q.Limit]
		last := out[len(out)-1]
		next = &page.Cursor{At: last.At, ID: uuid.UUID(last.ID)}
	}
	return out, next, nil
}

// InboxUnread counts the user's unread notices that the inbox shows, up to unreadCap.
func InboxUnread(ctx context.Context, tx pg.Tx, user uuid.UUID) (n int, err error) {
	err = tx.QueryRow(ctx, `SELECT count(*) FROM (SELECT 1`+inboxVisible+` AND n.read_at IS NULL LIMIT `+strconv.Itoa(unreadCap)+`) c`, user).Scan(&n)
	return n, err
}

// MarkNoticeRead marks one of the user's notices read, keeping the first time if it was already. Another user's notice
// is not found, as is one that does not exist.
func MarkNoticeRead(ctx context.Context, tx pg.Tx, user uuid.UUID, id NoticeID) error {
	if _, err := tx.Exec(ctx, `UPDATE accounts.user_notices SET read_at=clock_timestamp() WHERE id=$1 AND user_id=$2 AND read_at IS NULL`, id, user); err != nil {
		return err
	}
	var found bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM accounts.user_notices WHERE id=$1 AND user_id=$2)`, id, user).Scan(&found); err != nil {
		return err
	}
	if !found {
		return ErrNotFound
	}
	return nil
}

// MarkAllNoticesRead marks every unread notice the inbox shows the user as read, and says how many changed. A kind the
// user keeps out of the inbox is not marked: it was never seen, and shows as unread if the user turns it back on.
func MarkAllNoticesRead(ctx context.Context, tx pg.Tx, user uuid.UUID) (int64, error) {
	tag, err := tx.Exec(ctx, `UPDATE accounts.user_notices SET read_at=clock_timestamp() WHERE id IN (SELECT n.id`+inboxVisible+` AND n.read_at IS NULL)`, user)
	return tag.RowsAffected(), err
}

// UserAnnouncement is a site announcement with when this user read it; ReadAt is nil while unread.
type UserAnnouncement struct {
	Announcement
	ReadAt *time.Time
}

// activeAnnouncement is the condition an announcement is shown under at $2.
const activeAnnouncement = `a.site_id=$1 AND a.withdrawn_at IS NULL AND a.starts_at<=$2 AND a.ends_at>$2`

// ActiveAnnouncements returns only the requested site's active publications, each with the user's own read mark.
func ActiveAnnouncements(ctx context.Context, tx pg.Tx, site, user uuid.UUID, now time.Time) ([]UserAnnouncement, error) {
	rows, err := tx.Query(ctx, `SELECT a.id,a.site_id,a.title,a.body,a.starts_at,a.ends_at,r.read_at
 FROM accounts.announcements a LEFT JOIN accounts.announcement_reads r ON r.announcement_id=a.id AND r.user_id=$3
 WHERE `+activeAnnouncement+` ORDER BY a.starts_at DESC,a.id DESC LIMIT 100`, site, now, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []UserAnnouncement{}
	for rows.Next() {
		var a UserAnnouncement
		if err = rows.Scan(&a.ID, &a.Site, &a.Title, &a.Body, &a.StartsAt, &a.EndsAt, &a.ReadAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// UnreadAnnouncements counts the site's active announcements the user has not read.
func UnreadAnnouncements(ctx context.Context, tx pg.Tx, site, user uuid.UUID, now time.Time) (n int, err error) {
	err = tx.QueryRow(ctx, `SELECT count(*) FROM (SELECT 1 FROM accounts.announcements a
 WHERE `+activeAnnouncement+` AND NOT EXISTS (SELECT 1 FROM accounts.announcement_reads r WHERE r.announcement_id=a.id AND r.user_id=$3)
 LIMIT `+strconv.Itoa(unreadCap)+`) c`, site, now, user).Scan(&n)
	return n, err
}

// MarkAnnouncementRead marks an announcement the user's site shows at now as read by the user. Another site's, one
// that has not started or has ended or been withdrawn, and one that does not exist are not found; a second mark
// changes nothing.
func MarkAnnouncementRead(ctx context.Context, tx pg.Tx, site, account, user uuid.UUID, id AnnouncementID, now time.Time) error {
	tag, err := tx.Exec(ctx, `INSERT INTO accounts.announcement_reads(user_id,announcement_id,site_id,account_id)
 SELECT $5,a.id,$1,$4 FROM accounts.announcements a WHERE a.id=$3 AND `+activeAnnouncement+` ON CONFLICT DO NOTHING`, site, now, id, account, user)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 1 {
		return nil
	}
	var found bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM accounts.announcements a WHERE a.id=$3 AND `+activeAnnouncement+`)`, site, now, id).Scan(&found); err != nil {
		return err
	}
	if !found {
		return ErrNotFound
	}
	return nil
}

// MarkAllAnnouncementsRead marks every announcement the user's site shows at now as read, and says how many changed.
func MarkAllAnnouncementsRead(ctx context.Context, tx pg.Tx, site, account, user uuid.UUID, now time.Time) (int64, error) {
	tag, err := tx.Exec(ctx, `INSERT INTO accounts.announcement_reads(user_id,announcement_id,site_id,account_id)
 SELECT $4,a.id,$1,$3 FROM accounts.announcements a WHERE `+activeAnnouncement+` ON CONFLICT DO NOTHING`, site, now, account, user)
	return tag.RowsAffected(), err
}

// inboxKind is what a kind looks like in the table's own list, so a switch can name one before the code knows it.
var inboxKind = regexp.MustCompile(`^[a-z][a-z0-9_]{0,39}$`)

// maxInboxOff bounds the stored set: far above the number of kinds there will be.
const maxInboxOff = 32

// normalizeInboxOff returns the kinds sorted and without repeats, or ErrNotificationPreferences for a value that cannot
// be a kind. The result is never nil, so an empty set is stored as empty, not as "leave alone".
func normalizeInboxOff(kinds []string) ([]string, error) {
	out := slices.Clone(kinds)
	slices.Sort(out)
	out = slices.Compact(out)
	if len(out) > maxInboxOff {
		return nil, ErrNotificationPreferences
	}
	for _, k := range out {
		if !inboxKind.MatchString(k) {
			return nil, ErrNotificationPreferences
		}
	}
	if out == nil {
		out = []string{}
	}
	return out, nil
}

// inboxScope is the principal's own account and site, and the guard every inbox call starts with: a signed-in console
// user, past any pending second factor.
func inboxScope(p Principal) (pg.Scope, error) {
	if p.user == (UserID{}) || p.Pending() || p.surface != Console {
		return pg.Scope{}, ErrNoSession
	}
	return pg.AccountScopeIn(uuid.UUID(p.site), uuid.UUID(p.account)), nil
}

// Inbox lists the principal's own notices.
func (s *Service) Inbox(ctx context.Context, p Principal, q InboxQuery) (out []InboxNotice, next *page.Cursor, err error) {
	scope, err := inboxScope(p)
	if err != nil {
		return nil, nil, err
	}
	err = s.db.ReadTx(ctx, scope, func(tx pg.Tx) (err error) {
		out, next, err = ListInbox(ctx, tx, uuid.UUID(p.user), q)
		return err
	})
	for i := range out {
		if out[i].Kind == "new_location" {
			out[i].Place, out[i].Detail = s.places.LookupNetwork(out[i].Detail), ""
		}
	}
	return out, next, err
}

// Unread is what the bell counts: the principal's unread notices and unread announcements, each up to unreadCap.
type Unread struct{ Notices, Announcements int }

// InboxUnread counts what the principal has not read.
func (s *Service) InboxUnread(ctx context.Context, p Principal, now time.Time) (out Unread, err error) {
	scope, err := inboxScope(p)
	if err != nil {
		return out, err
	}
	err = s.db.ReadTx(ctx, scope, func(tx pg.Tx) (err error) {
		if out.Notices, err = InboxUnread(ctx, tx, uuid.UUID(p.user)); err != nil {
			return err
		}
		out.Announcements, err = UnreadAnnouncements(ctx, tx, uuid.UUID(p.site), uuid.UUID(p.user), now)
		return err
	})
	return out, err
}

// MarkNoticeRead marks one of the principal's notices read.
func (s *Service) MarkNoticeRead(ctx context.Context, p Principal, id NoticeID) error {
	scope, err := inboxScope(p)
	if err != nil {
		return err
	}
	return s.db.Tx(ctx, scope, func(tx pg.Tx) error { return MarkNoticeRead(ctx, tx, uuid.UUID(p.user), id) })
}

// MarkAllNoticesRead marks every notice the principal's inbox shows as read and says how many changed.
func (s *Service) MarkAllNoticesRead(ctx context.Context, p Principal) (n int64, err error) {
	scope, err := inboxScope(p)
	if err != nil {
		return 0, err
	}
	err = s.db.Tx(ctx, scope, func(tx pg.Tx) (err error) {
		n, err = MarkAllNoticesRead(ctx, tx, uuid.UUID(p.user))
		return err
	})
	return n, err
}

// MarkAnnouncementRead marks one announcement of the principal's site as read by the principal.
func (s *Service) MarkAnnouncementRead(ctx context.Context, p Principal, id AnnouncementID, now time.Time) error {
	scope, err := inboxScope(p)
	if err != nil {
		return err
	}
	return s.db.Tx(ctx, scope, func(tx pg.Tx) error {
		return MarkAnnouncementRead(ctx, tx, uuid.UUID(p.site), uuid.UUID(p.account), uuid.UUID(p.user), id, now)
	})
}

// MarkAllAnnouncementsRead marks every announcement the principal's site shows as read and says how many changed.
func (s *Service) MarkAllAnnouncementsRead(ctx context.Context, p Principal, now time.Time) (n int64, err error) {
	scope, err := inboxScope(p)
	if err != nil {
		return 0, err
	}
	err = s.db.Tx(ctx, scope, func(tx pg.Tx) (err error) {
		n, err = MarkAllAnnouncementsRead(ctx, tx, uuid.UUID(p.site), uuid.UUID(p.account), uuid.UUID(p.user), now)
		return err
	})
	return n, err
}
