package accounts_test

import (
	"context"
	"errors"
	"log/slog"
	"net/mail"
	"strconv"
	"testing"
	"time"
	"uuid"

	"github.com/google/go-cmp/cmp"

	"axiom/internal/accounts"
	axmail "axiom/internal/platform/mail"
	"axiom/internal/platform/page"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// u3 is a second user of site s1, in account p: what one user reads, marks or hides must not reach the other even
// when one caller can see both accounts, as a member of a team will.
var u3 = uuid.NewV7()

// inboxDB is a seeded database with u3 added.
func inboxDB(t *testing.T) (*pg.DB, pgtest.Database) {
	t.Helper()
	db, database := open(t)
	if err := pgtest.Run(t.Context(), database.Superuser, ids.Replace(user("'"+u3.String()+"'", ":s1", ":p", "NULL"))); err != nil {
		t.Fatal(err)
	}
	return db, database
}

var (
	mineA1 = pg.NewScope(false, nil, []uuid.UUID{a1, p})
	mineS1 = pg.NewScope(false, []uuid.UUID{s1}, []uuid.UUID{a1, p})
)

// addNotice writes one notice as a writer of the notices table does, and returns its ID.
func addNotice(t *testing.T, db *pg.DB, site, account, user uuid.UUID, kind string, at time.Time) accounts.NoticeID {
	t.Helper()
	var id uuid.UUID
	noticeTx(t, db, func(tx pg.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,at) VALUES($1,$2,$3,$4,$5,7,$6) RETURNING id`,
			site, account, user, uuid.NewV7().String(), kind, at).Scan(&id)
	})
	return accounts.NoticeID(id)
}

func inboxPage(t *testing.T, db *pg.DB, scope pg.Scope, user uuid.UUID, q accounts.InboxQuery) (rows []accounts.InboxNotice, next *page.Cursor) {
	t.Helper()
	if q.Limit == 0 {
		q.Limit = 50
	}
	if err := db.ReadTx(t.Context(), scope, func(tx pg.Tx) (err error) {
		rows, next, err = accounts.ListInbox(t.Context(), tx, user, q)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return rows, next
}

func inboxOf(t *testing.T, db *pg.DB, scope pg.Scope, user uuid.UUID, q accounts.InboxQuery) []accounts.InboxNotice {
	t.Helper()
	rows, _ := inboxPage(t, db, scope, user, q)
	return rows
}

func noticeIDs(rows []accounts.InboxNotice) []accounts.NoticeID {
	out := make([]accounts.NoticeID, len(rows))
	for i, r := range rows {
		out[i] = r.ID
	}
	return out
}

func unreadOf(t *testing.T, db *pg.DB, scope pg.Scope, user uuid.UUID) (n int) {
	t.Helper()
	if err := db.ReadTx(t.Context(), scope, func(tx pg.Tx) (err error) {
		n, err = accounts.InboxUnread(t.Context(), tx, user)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return n
}

func markRead(t *testing.T, db *pg.DB, scope pg.Scope, user uuid.UUID, id accounts.NoticeID) error {
	t.Helper()
	return db.Tx(t.Context(), scope, func(tx pg.Tx) error { return accounts.MarkNoticeRead(t.Context(), tx, user, id) })
}

func markAllRead(t *testing.T, db *pg.DB, scope pg.Scope, user uuid.UUID) (n int64) {
	t.Helper()
	if err := db.Tx(t.Context(), scope, func(tx pg.Tx) (err error) {
		n, err = accounts.MarkAllNoticesRead(t.Context(), tx, user)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return n
}

func setInboxOff(t *testing.T, db *pg.DB, user uuid.UUID, off []string) {
	t.Helper()
	noticeTx(t, db, func(tx pg.Tx) error {
		return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, user, accounts.NotificationPreferences{Language: "en", LowBalance: true, TopUp: true, FactorChanged: true}, accounts.OptionalSwitches{InboxOff: &off})
	})
}

// TestInboxHoldsOnlyTheUsersOwnNotices: another user of the same account and another account's user have notices of
// their own; none is listed, counted, marked read or found by ID.
func TestInboxHoldsOnlyTheUsersOwnNotices(t *testing.T) {
	t.Parallel()
	db, _ := inboxDB(t)
	at := time.Now().Add(-time.Hour)
	mine := addNotice(t, db, s1, a1, u1, "low_balance", at)
	sibling := addNotice(t, db, s1, p, u3, "low_balance", at)
	foreign := addNotice(t, db, s2, a2, u2, "top_up", at)

	if diff := cmp.Diff([]accounts.NoticeID{mine}, noticeIDs(inboxOf(t, db, mineA1, u1, accounts.InboxQuery{}))); diff != "" {
		t.Errorf("u1's inbox (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]accounts.NoticeID{sibling}, noticeIDs(inboxOf(t, db, mineA1, u3, accounts.InboxQuery{}))); diff != "" {
		t.Errorf("u3's inbox (-want +got):\n%s", diff)
	}
	for _, other := range []accounts.NoticeID{sibling, foreign} {
		if err := markRead(t, db, mineA1, u1, other); !errors.Is(err, accounts.ErrNotFound) {
			t.Errorf("marking %s: %v, want not found", other.TypeID(), err)
		}
	}
	if got := markAllRead(t, db, mineA1, u1); got != 1 {
		t.Errorf("mark all changed %d, want only u1's one", got)
	}
	if got := unreadOf(t, db, mineA1, u3); got != 1 {
		t.Errorf("u3 unread after u1 read everything: %d, want 1", got)
	}
	if got := texts(t, db, platform, "SELECT count(*)::text FROM accounts.user_notices WHERE read_at IS NOT NULL"); got[0] != "1" {
		t.Errorf("notices read: %v, want only u1's", got)
	}
}

// threeNotices writes a low-balance, a top-up and a factor notice for u1, oldest first.
func threeNotices(t *testing.T, db *pg.DB) (low, top, factor accounts.NoticeID) {
	t.Helper()
	at := time.Now().Add(-time.Hour)
	low = addNotice(t, db, s1, a1, u1, "low_balance", at)
	top = addNotice(t, db, s1, a1, u1, "top_up", at.Add(time.Minute))
	factor = addNotice(t, db, s1, a1, u1, "factor_changed", at.Add(2*time.Minute))
	return low, top, factor
}

// TestInboxReadMarkKeepsTheFirstTime: a mark may be repeated and keeps its first time, the unread count follows it,
// mark all changes only what is unread, and an ID that does not exist is not found.
func TestInboxReadMarkKeepsTheFirstTime(t *testing.T) {
	t.Parallel()
	db, _ := inboxDB(t)
	_, top, _ := threeNotices(t, db)
	if got := unreadOf(t, db, mineA1, u1); got != 3 {
		t.Fatalf("unread %d, want 3", got)
	}
	readAt := func() *time.Time { return inboxOf(t, db, mineA1, u1, accounts.InboxQuery{})[1].ReadAt }
	if err := markRead(t, db, mineA1, u1, top); err != nil {
		t.Fatal(err)
	}
	first := readAt()
	if first == nil {
		t.Fatal("marked notice has no read time")
	}
	if err := markRead(t, db, mineA1, u1, top); err != nil {
		t.Fatalf("repeated mark: %v", err)
	}
	if again := readAt(); again == nil || !again.Equal(*first) {
		t.Errorf("repeated mark moved the read time from %v to %v", first, again)
	}
	if got := unreadOf(t, db, mineA1, u1); got != 2 {
		t.Errorf("unread %d, want 2", got)
	}
	if got := markAllRead(t, db, mineA1, u1); got != 2 {
		t.Errorf("mark all changed %d, want the 2 unread", got)
	}
	if got, again := unreadOf(t, db, mineA1, u1), markAllRead(t, db, mineA1, u1); got != 0 || again != 0 {
		t.Errorf("after mark all: unread %d, changed %d again, want 0 and 0", got, again)
	}
	if err := markRead(t, db, mineA1, u1, accounts.NoticeID(uuid.NewV7())); !errors.Is(err, accounts.ErrNotFound) {
		t.Errorf("unknown ID: %v, want not found", err)
	}
}

// TestInboxFiltersNarrowTheNewestFirstPage: the page is newest first and carries the notice's facts, and the unread
// and kind filters narrow it.
func TestInboxFiltersNarrowTheNewestFirstPage(t *testing.T) {
	t.Parallel()
	db, _ := inboxDB(t)
	low, top, factor := threeNotices(t, db)
	all := inboxOf(t, db, mineA1, u1, accounts.InboxQuery{})
	if diff := cmp.Diff([]accounts.NoticeID{factor, top, low}, noticeIDs(all)); diff != "" {
		t.Fatalf("newest first (-want +got):\n%s", diff)
	}
	if all[0].Kind != "factor_changed" || all[0].Value != "7" || all[0].ReadAt != nil || all[0].Source == "" {
		t.Fatalf("first item: %+v", all[0])
	}
	if err := markRead(t, db, mineA1, u1, top); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name string
		q    accounts.InboxQuery
		want []accounts.NoticeID
	}{
		{"unread only", accounts.InboxQuery{Unread: true}, []accounts.NoticeID{factor, low}},
		{"kinds", accounts.InboxQuery{Kinds: []string{"low_balance", "top_up"}}, []accounts.NoticeID{top, low}},
		{"unread kinds", accounts.InboxQuery{Unread: true, Kinds: []string{"top_up", "factor_changed"}}, []accounts.NoticeID{factor}},
	} {
		if diff := cmp.Diff(c.want, noticeIDs(inboxOf(t, db, mineA1, u1, c.q))); diff != "" {
			t.Errorf("%s (-want +got):\n%s", c.name, diff)
		}
	}
}

// TestInboxPagesWalkEveryNoticeOnce: notices that share a time are still ordered, so a page boundary neither repeats nor
// skips one.
func TestInboxPagesWalkEveryNoticeOnce(t *testing.T) {
	t.Parallel()
	db, _ := inboxDB(t)
	at := time.Now().Add(-time.Hour)
	for i := range 5 {
		addNotice(t, db, s1, a1, u1, "top_up", at.Add(time.Duration(i/2)*time.Second))
	}
	whole := noticeIDs(inboxOf(t, db, mineA1, u1, accounts.InboxQuery{}))
	var got []accounts.NoticeID
	var sizes []int
	var after *page.Cursor
	for {
		rows, next := inboxPage(t, db, mineA1, u1, accounts.InboxQuery{Limit: 2, After: after})
		got, sizes = append(got, noticeIDs(rows)...), append(sizes, len(rows))
		if next == nil {
			break
		}
		after = next
	}
	if diff := cmp.Diff([]int{2, 2, 1}, sizes); diff != "" {
		t.Errorf("page sizes (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(whole, got); len(whole) != 5 || diff != "" {
		t.Errorf("the pages are the whole list in order (-whole +pages):\n%s", diff)
	}
}

// TestInboxPreferenceHidesAKindWithoutTouchingOthers: a kind switched off in the inbox is neither listed nor counted
// nor marked by mark all, and shows again, still unread, when switched back on; a kind nobody has heard of is shown
// until its user hides it.
func TestInboxPreferenceHidesAKindWithoutTouchingOthers(t *testing.T) {
	t.Parallel()
	db, database := inboxDB(t)
	// A kind a later unit adds needs no code here: only the table's own list of kinds has to know it.
	if err := pgtest.Run(t.Context(), database.Superuser, "ALTER TABLE accounts.user_notices DROP CONSTRAINT user_notices_kind_check"); err != nil {
		t.Fatal(err)
	}
	at := time.Now().Add(-time.Hour)
	low := addNotice(t, db, s1, a1, u1, "low_balance", at)
	top := addNotice(t, db, s1, a1, u1, "top_up", at.Add(time.Minute))
	fresh := addNotice(t, db, s1, a1, u1, "key_expiring", at.Add(2*time.Minute))
	sibling := addNotice(t, db, s1, p, u3, "top_up", at)

	if diff := cmp.Diff([]accounts.NoticeID{fresh, top, low}, noticeIDs(inboxOf(t, db, mineA1, u1, accounts.InboxQuery{}))); diff != "" {
		t.Fatalf("a new kind shows by default (-want +got):\n%s", diff)
	}
	setInboxOff(t, db, u1, []string{"top_up", "key_expiring"})
	if diff := cmp.Diff([]accounts.NoticeID{low}, noticeIDs(inboxOf(t, db, mineA1, u1, accounts.InboxQuery{}))); diff != "" {
		t.Errorf("hidden kinds (-want +got):\n%s", diff)
	}
	if got := unreadOf(t, db, mineA1, u1); got != 1 {
		t.Errorf("unread with two kinds hidden: %d, want 1", got)
	}
	if got := markAllRead(t, db, mineA1, u1); got != 1 {
		t.Errorf("mark all changed %d, want only what the user sees", got)
	}
	if diff := cmp.Diff([]accounts.NoticeID{sibling}, noticeIDs(inboxOf(t, db, mineA1, u3, accounts.InboxQuery{}))); diff != "" {
		t.Errorf("u3's choice is its own (-want +got):\n%s", diff)
	}
	setInboxOff(t, db, u1, []string{"key_expiring"})
	rows := inboxOf(t, db, mineA1, u1, accounts.InboxQuery{Unread: true})
	if diff := cmp.Diff([]accounts.NoticeID{top}, noticeIDs(rows)); diff != "" {
		t.Errorf("a kind shown again keeps its unread state (-want +got):\n%s", diff)
	}
}

// dispatchNotices dispatches what is waiting with a mailer that accepts mail into the outbox.
func dispatchNotices(t *testing.T, db *pg.DB) {
	t.Helper()
	logger := slog.New(slog.DiscardHandler)
	q := db.NewQueue(logger, platform, nil)
	m, err := axmail.Register(t.Context(), db, q, axmail.Config{Host: "localhost", Port: 1, From: mail.Address{Address: "notices@example.com"}}, nil, nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	if err = q.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(t.Context()), 10*time.Second)
		defer cancel()
		if err := q.Stop(ctx); err != nil {
			t.Error(err)
		}
	})
	noticeTx(t, db, func(tx pg.Tx) error { _, err := accounts.DispatchUserNotices(t.Context(), tx, q, m, nil); return err })
}

type switchCase struct {
	name               string
	emailOn            bool
	inboxOff           []string
	wantMail, wantRows int
}

func (c switchCase) run(t *testing.T) {
	t.Parallel()
	db, _ := inboxDB(t)
	noticeTx(t, db, func(tx pg.Tx) error {
		off := c.inboxOff
		prefs := accounts.NotificationPreferences{Language: "en", LowBalance: c.emailOn, TopUp: true, FactorChanged: true, Threshold: 100}
		return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, u1, prefs, accounts.OptionalSwitches{InboxOff: &off})
	})
	noticeTx(t, db, func(tx pg.Tx) error {
		return accounts.RecordBalanceNotices(t.Context(), tx, []accounts.BalanceNotice{{ID: uuid.NewV7(), Site: s1, Account: a1, Previous: 200, Balance: 50}})
	})
	if got := texts(t, db, platform, "SELECT count(*)::text FROM accounts.user_notices WHERE user_id='"+u1.String()+"'"); got[0] != "1" {
		t.Fatalf("notices written: %v, want 1 whatever the switches say", got)
	}
	dispatchNotices(t, db)
	if got := texts(t, db, platform, "SELECT count(*)::text FROM platform.mail_outbox"); got[0] != strconv.Itoa(c.wantMail) {
		t.Errorf("mails %v, want %d", got, c.wantMail)
	}
	if got := len(inboxOf(t, db, mineA1, u1, accounts.InboxQuery{})); got != c.wantRows {
		t.Errorf("inbox rows %d, want %d", got, c.wantRows)
	}
}

// TestInboxAndEmailSwitchesAreIndependent: the notice is written whatever either switch says, the email goes out by the
// email switch alone, and the inbox shows it by the inbox switch alone.
func TestInboxAndEmailSwitchesAreIndependent(t *testing.T) {
	t.Parallel()
	for _, c := range []switchCase{
		{"email off, inbox on", false, nil, 0, 1},
		{"email on, inbox off", true, []string{"low_balance"}, 1, 0},
		{"both on", true, nil, 1, 1},
		{"both off", false, []string{"low_balance"}, 0, 0},
	} {
		t.Run(c.name, c.run)
	}
}

// TestInboxOffPreferenceIsASetOfKinds: left out it keeps what is stored, empty clears it, a list is kept sorted and
// without repeats, and a value that cannot be a kind is refused.
func TestInboxOffPreferenceIsASetOfKinds(t *testing.T) {
	t.Parallel()
	db, _ := inboxDB(t)
	read := func() []string {
		var p accounts.NotificationPreferences
		noticeTx(t, db, func(tx pg.Tx) (err error) {
			p, err = accounts.GetNotificationPreferences(t.Context(), tx, u1)
			return err
		})
		return p.InboxOff
	}
	write := func(off *[]string) error {
		return db.Tx(t.Context(), platform, func(tx pg.Tx) error {
			return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, u1, accounts.NotificationPreferences{Language: "en"}, accounts.OptionalSwitches{InboxOff: off})
		})
	}
	set := func(kinds ...string) *[]string { return &kinds }
	if got := read(); got == nil || len(got) != 0 {
		t.Fatalf("default %#v, want an empty list: every kind on", got)
	}
	long := make([]string, 33)
	for i := range long {
		long[i] = "kind_" + string(rune('a'+i%26)) + string(rune('a'+i/26))
	}
	for _, c := range []struct {
		name    string
		off     *[]string
		want    []string
		refused bool
	}{
		{"set sorted and deduplicated", set("top_up", "low_balance", "top_up"), []string{"low_balance", "top_up"}, false},
		{"left out keeps", nil, []string{"low_balance", "top_up"}, false},
		{"empty clears", set(), []string{}, false},
		{"upper case", set("Top_Up"), []string{}, true},
		{"not a word", set("top up"), []string{}, true},
		{"empty kind", set(""), []string{}, true},
		{"too long a kind", set("a123456789012345678901234567890123456789x"), []string{}, true},
		{"too many kinds", &long, []string{}, true},
	} {
		err := write(c.off)
		if c.refused != errors.Is(err, accounts.ErrNotificationPreferences) || !c.refused && err != nil {
			t.Errorf("%s: %v, want refused %v", c.name, err, c.refused)
		}
		if diff := cmp.Diff(c.want, read()); diff != "" {
			t.Errorf("%s (-want +got):\n%s", c.name, diff)
		}
	}
}

func publish(t *testing.T, db *pg.DB, site uuid.UUID, title string, from, to time.Time) accounts.AnnouncementID {
	t.Helper()
	id := accounts.AnnouncementID(uuid.NewV7())
	noticeTx(t, db, func(tx pg.Tx) error {
		return accounts.PublishAnnouncement(t.Context(), tx, accounts.Announcement{ID: id, Site: site, Title: title, Body: "body", StartsAt: from, EndsAt: to})
	})
	return id
}

// announcements is a site with a few announcements, read as the users of s1 do.
type announcements struct {
	t                          *testing.T
	db                         *pg.DB
	now                        time.Time
	first, second, other, soon accounts.AnnouncementID
}

func newAnnouncements(t *testing.T) announcements {
	t.Helper()
	db, _ := inboxDB(t)
	now, hour := time.Now(), time.Hour
	return announcements{
		t: t, db: db, now: now,
		first:  publish(t, db, s1, "first", now.Add(-2*hour), now.Add(hour)),
		second: publish(t, db, s1, "second", now.Add(-hour), now.Add(hour)),
		other:  publish(t, db, s2, "other site", now.Add(-hour), now.Add(hour)),
		soon:   publish(t, db, s1, "not yet", now.Add(hour), now.Add(2*hour)),
	}
}

// account is the account a user of the fixture belongs to.
func account(user uuid.UUID) uuid.UUID {
	if user == u3 {
		return p
	}
	return a1
}

func (x announcements) read(f func(tx pg.Tx) error) {
	x.t.Helper()
	if err := x.db.Tx(x.t.Context(), mineS1, f); err != nil {
		x.t.Fatal(err)
	}
}

// marks is which of the site's shown announcements the user has read.
func (x announcements) marks(user uuid.UUID) map[accounts.AnnouncementID]bool {
	x.t.Helper()
	out := map[accounts.AnnouncementID]bool{}
	x.read(func(tx pg.Tx) error {
		rows, err := accounts.ActiveAnnouncements(x.t.Context(), tx, s1, user, x.now)
		for _, a := range rows {
			out[a.ID] = a.ReadAt != nil
		}
		return err
	})
	return out
}

func (x announcements) unread(user uuid.UUID) (n int) {
	x.t.Helper()
	x.read(func(tx pg.Tx) (err error) {
		n, err = accounts.UnreadAnnouncements(x.t.Context(), tx, s1, user, x.now)
		return err
	})
	return n
}

func (x announcements) mark(user uuid.UUID, id accounts.AnnouncementID) error {
	return x.db.Tx(x.t.Context(), mineS1, func(tx pg.Tx) error {
		return accounts.MarkAnnouncementRead(x.t.Context(), tx, s1, account(user), user, id, x.now)
	})
}

func (x announcements) markAll(user uuid.UUID) (n int64) {
	x.t.Helper()
	x.read(func(tx pg.Tx) (err error) {
		n, err = accounts.MarkAllAnnouncementsRead(x.t.Context(), tx, s1, account(user), user, x.now)
		return err
	})
	return n
}

// TestAnnouncementReadMarksArePerUser: a mark is the user's own, mark all marks only the caller's, marking twice
// changes nothing, and the announcement itself is never copied.
func TestAnnouncementReadMarksArePerUser(t *testing.T) {
	t.Parallel()
	x := newAnnouncements(t)
	if x.unread(u1) != 2 || x.unread(u3) != 2 {
		t.Fatalf("before any mark: u1 %d, u3 %d unread, want 2 and 2", x.unread(u1), x.unread(u3))
	}
	for range 2 {
		if err := x.mark(u1, x.first); err != nil {
			t.Fatalf("marking: %v", err)
		}
	}
	if diff := cmp.Diff(map[accounts.AnnouncementID]bool{x.first: true, x.second: false}, x.marks(u1)); diff != "" {
		t.Errorf("u1's list (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(map[accounts.AnnouncementID]bool{x.first: false, x.second: false}, x.marks(u3)); diff != "" {
		t.Errorf("u3's list is unmarked (-want +got):\n%s", diff)
	}
	if got := x.markAll(u1); got != 1 || x.unread(u1) != 0 || x.unread(u3) != 2 {
		t.Errorf("mark all: changed %d; unread u1 %d, u3 %d; want 1, 0 and 2", got, x.unread(u1), x.unread(u3))
	}
	if got := texts(t, x.db, platform, "SELECT count(*)::text FROM accounts.announcements"); got[0] != "4" {
		t.Errorf("announcements %v, want the 4 published and no copy per user", got)
	}
}

// TestOnlyAShownAnnouncementCanBeMarked: another site's, one that has not started, a withdrawn one and one that does
// not exist are not found, and a withdrawn one stops counting.
func TestOnlyAShownAnnouncementCanBeMarked(t *testing.T) {
	t.Parallel()
	x := newAnnouncements(t)
	for name, id := range map[string]accounts.AnnouncementID{"another site's": x.other, "not yet started": x.soon, "unknown": accounts.AnnouncementID(uuid.NewV7())} {
		if err := x.mark(u1, id); !errors.Is(err, accounts.ErrNotFound) {
			t.Errorf("marking %s: %v, want not found", name, err)
		}
	}
	noticeTx(t, x.db, func(tx pg.Tx) error { return accounts.WithdrawAnnouncement(t.Context(), tx, x.second) })
	if err := x.mark(u1, x.second); !errors.Is(err, accounts.ErrNotFound) {
		t.Errorf("marking a withdrawn one: %v, want not found", err)
	}
	if x.unread(u3) != 1 {
		t.Errorf("a withdrawn announcement still counts: u3 %d unread, want 1", x.unread(u3))
	}
}
