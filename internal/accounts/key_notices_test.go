package accounts_test

import (
	"context"
	"log/slog"
	"net/mail"
	"strconv"
	"strings"
	"testing"
	"time"

	"axiom/internal/accounts"
	axmail "axiom/internal/platform/mail"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/pgtest"
)

// reminderJob is a database with k1 an old key of an active account, and the job that writes reminders for it as of now.
type reminderJob struct {
	t        *testing.T
	db       *pg.DB
	database pgtest.Database
	now      time.Time
}

func newReminderJob(t *testing.T) reminderJob {
	t.Helper()
	db, database := open(t)
	return reminderJob{t, db, database, time.Now().UTC().Truncate(time.Second)}
}

// at is the SQL text of a time d from now.
func (j reminderJob) at(d time.Duration) string { return "'" + j.now.Add(d).Format(time.RFC3339) + "'" }

// run is one run of the job, and how many notices it wrote.
func (j reminderJob) run() int64 {
	j.t.Helper()
	var n int64
	noticeTx(j.t, j.db, func(tx pg.Tx) (err error) {
		n, err = accounts.RecordKeyExpiryNotices(j.t.Context(), tx, j.now)
		return err
	})
	return n
}

// sql runs statements as the superuser, with the IDs spelled as in the seed.
func (j reminderJob) sql(statements string) {
	j.t.Helper()
	if err := pgtest.Run(j.t.Context(), j.database.Superuser, ids.Replace(statements)); err != nil {
		j.t.Fatal(err)
	}
}

// fresh clears the notices and puts k1 in the state set describes: an old, enabled key of an active account.
func (j reminderJob) fresh(set string) {
	j.t.Helper()
	j.sql(`DELETE FROM accounts.user_notices;
UPDATE accounts.notification_preferences SET key_expiring=true;
UPDATE accounts.accounts SET status='active' WHERE id=:a1;
UPDATE accounts.users SET status='active' WHERE id=:u1;
UPDATE accounts.api_keys SET created_at=now()-interval '30 days', status='active', deleted_at=NULL, expires_at=NULL WHERE id=:k1;
UPDATE accounts.api_keys SET ` + set + ` WHERE id=:k1`)
}

func (j reminderJob) reminders() string {
	j.t.Helper()
	return texts(j.t, j.db, platform, `SELECT count(*)::text FROM accounts.user_notices WHERE kind='key_expiring'`)[0]
}

func (j reminderJob) setSwitch(on bool) {
	j.t.Helper()
	noticeTx(j.t, j.db, func(tx pg.Tx) error {
		return accounts.SetNotificationPreferences(j.t.Context(), tx, s1, a1, u1, accounts.NotificationPreferences{Language: "en"}, accounts.OptionalSwitches{KeyExpiring: &on})
	})
}

// TestKeyExpiryReminderWindow: a key is reminded of when its expiry is within 72 hours and not yet past, and only while
// it can be used and was made with a life longer than that.
func TestKeyExpiryReminderWindow(t *testing.T) {
	t.Parallel()
	j := newReminderJob(t)
	for _, c := range []struct {
		name, set string
		want      string
	}{
		{"two days left", "expires_at=" + j.at(48*time.Hour), "1"},
		{"exactly 72 hours left", "expires_at=" + j.at(72*time.Hour), "1"},
		{"a second more than 72 hours", "expires_at=" + j.at(72*time.Hour+time.Second), "0"},
		{"already expired", "expires_at=" + j.at(-time.Minute), "0"},
		{"expires now", "expires_at=" + j.at(0), "0"},
		{"no expiry", "expires_at=NULL", "0"},
		{"disabled", "expires_at=" + j.at(48*time.Hour) + ", status='disabled'", "0"},
		{"deleted", "expires_at=" + j.at(48*time.Hour) + ", deleted_at=now()", "0"},
		// A key made short on purpose was never 72 hours from its expiry, so it has nothing to be reminded of.
		{"made with a short life", "expires_at=" + j.at(48*time.Hour) + ", created_at=" + j.at(-time.Hour), "0"},
	} {
		j.fresh(c.set)
		j.run()
		if got := j.reminders(); got != c.want {
			t.Errorf("%s: %s reminders, want %s", c.name, got, c.want)
		}
	}
}

// TestKeyExpiryReminderOncePerExpiry: a key is reminded once for an expiry value, with what the mail needs of it; when
// the owner moves the expiry the reminder follows the new date once, and moving it back reminds of nothing new.
func TestKeyExpiryReminderOncePerExpiry(t *testing.T) {
	t.Parallel()
	j := newReminderJob(t)
	j.fresh("expires_at=" + j.at(48*time.Hour))
	if got := j.run(); got != 1 {
		t.Fatalf("first run wrote %d", got)
	}
	for range 2 {
		if got := j.run(); got != 0 {
			t.Fatalf("a later run wrote %d notices for the same key and expiry", got)
		}
	}
	epoch := strconv.FormatInt(j.now.Add(48*time.Hour).Unix(), 10)
	notice := texts(t, j.db, platform, `SELECT kind||'|'||value::text||'|'||replace(detail,E'\n','/')||'|'||source FROM accounts.user_notices`)
	if want := "key_expiring|" + epoch + "|Key/abcd|" + k1.String() + ":" + epoch; len(notice) != 1 || notice[0] != want {
		t.Errorf("notice %q, want %q", notice, want)
	}
	j.sql(`UPDATE accounts.api_keys SET expires_at=` + j.at(60*time.Hour) + ` WHERE id=:k1`)
	if got := j.run(); got != 1 {
		t.Fatalf("re-dated key wrote %d", got)
	}
	if got := j.run(); got != 0 || j.reminders() != "2" {
		t.Fatalf("re-dated key reminded again: %d, %s in all", got, j.reminders())
	}
	j.sql(`UPDATE accounts.api_keys SET expires_at=` + j.at(48*time.Hour) + ` WHERE id=:k1`)
	if got := j.run(); got != 0 {
		t.Fatalf("an expiry already reminded of wrote %d", got)
	}
}

// TestKeyExpiryReminderRecipients: a disabled account or user gets nothing; the user's switch decides for the rest, and
// one turned on inside the window still gets its reminder, since an unwritten reminder uses up nothing.
func TestKeyExpiryReminderRecipients(t *testing.T) {
	t.Parallel()
	j := newReminderJob(t)
	expiring := "expires_at=" + j.at(48*time.Hour)
	for _, c := range []struct{ name, set string }{
		{"account disabled", `UPDATE accounts.accounts SET status='disabled' WHERE id=:a1`},
		{"user disabled", `UPDATE accounts.users SET status='disabled' WHERE id=:u1`},
	} {
		j.fresh(expiring)
		j.sql(c.set)
		j.run()
		if got := j.reminders(); got != "0" {
			t.Errorf("%s: %s reminders", c.name, got)
		}
	}
	j.fresh(expiring)
	j.setSwitch(false)
	j.run()
	if got := j.reminders(); got != "0" {
		t.Fatalf("switch off: %s reminders", got)
	}
	j.setSwitch(true)
	j.run()
	if got := j.reminders(); got != "1" {
		t.Fatalf("switch turned on again: %s reminders", got)
	}
}

// TestKeyExpiringSwitchDefaultsOn: a user who never saved preferences, and one whose update leaves the switch out, are
// both reminded.
func TestKeyExpiringSwitchDefaultsOn(t *testing.T) {
	t.Parallel()
	db, _ := open(t)
	read := func() bool {
		var p accounts.NotificationPreferences
		noticeTx(t, db, func(tx pg.Tx) (err error) {
			p, err = accounts.GetNotificationPreferences(t.Context(), tx, u1)
			return err
		})
		return p.KeyExpiring
	}
	if !read() {
		t.Fatal("not on by default")
	}
	off := false
	noticeTx(t, db, func(tx pg.Tx) error {
		return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, u1, accounts.NotificationPreferences{Language: "en"}, accounts.OptionalSwitches{KeyExpiring: &off})
	})
	if read() {
		t.Fatal("switch off was not stored")
	}
	noticeTx(t, db, func(tx pg.Tx) error {
		return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, u1, accounts.NotificationPreferences{Language: "zh"}, accounts.OptionalSwitches{})
	})
	if read() {
		t.Fatal("an update that left the switch out turned it back on")
	}
}

// mailNode is a database with a node whose mailer is configured and whose notification queue is started and paused, so
// the notices a test dispatches reach the mail outbox and stay there.
func mailNode(t *testing.T) (*pg.DB, pgtest.Database, *pg.Queue, *axmail.Mailer) {
	t.Helper()
	db, database := open(t)
	logger := slog.New(slog.DiscardHandler)
	q := db.NewQueue(logger, platform, nil)
	mailer, err := axmail.Register(t.Context(), db, q, axmail.Config{Host: "localhost", Port: 1, From: mail.Address{Address: "notices@example.com"}}, nil, nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = exec(t, db, platform, `INSERT INTO river.river_queue(name,paused_at) VALUES('notifications',now())`); err != nil {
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
	return db, database, q, mailer
}

// mailAndClosed is how many mails are waiting and how many notices are dispatched, as two digits.
func mailAndClosed(t *testing.T, db *pg.DB) string {
	t.Helper()
	return texts(t, db, platform, `SELECT (SELECT count(*) FROM platform.mail_outbox)::text||(SELECT count(*) FROM accounts.user_notices WHERE dispatched)::text`)[0]
}

// TestKeyNoticesAreDispatchedAsMail: a reminder row reaches the user's mailbox in their language with the console link of
// their site and the key's name and last four characters, and once the user has turned the switch off it is marked
// dispatched with no mail.
func TestKeyNoticesAreDispatchedAsMail(t *testing.T) {
	t.Parallel()
	db, database, q, mailer := mailNode(t)
	now := time.Now().UTC()
	if err := pgtest.Run(t.Context(), database.Superuser, ids.Replace(`UPDATE accounts.api_keys SET created_at=now()-interval '30 days', expires_at='`+now.Add(48*time.Hour).Format(time.RFC3339)+`' WHERE id=:k1`)); err != nil {
		t.Fatal(err)
	}
	noticeTx(t, db, func(tx pg.Tx) error {
		return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, u1, accounts.NotificationPreferences{Language: "zh"}, accounts.OptionalSwitches{})
	})
	noticeTx(t, db, func(tx pg.Tx) error { _, err := accounts.RecordKeyExpiryNotices(t.Context(), tx, now); return err })
	noticeTx(t, db, func(tx pg.Tx) error { _, err := accounts.DispatchUserNotices(t.Context(), tx, q, mailer); return err })
	got := texts(t, db, platform, `SELECT subject||'|'||text_body FROM platform.mail_outbox`)
	if len(got) != 1 || !strings.Contains(got[0], "Key 即将到期 (Key)") || !strings.Contains(got[0], "Key：Key（…abcd）") ||
		!strings.Contains(got[0], "https://main.example/console/keys") {
		t.Fatalf("mail: %q", got)
	}
	// A row written before the user turned the switch off is closed without a mail, not left to wait.
	off := false
	noticeTx(t, db, func(tx pg.Tx) error {
		return accounts.SetNotificationPreferences(t.Context(), tx, s1, a1, u1, accounts.NotificationPreferences{Language: "zh"}, accounts.OptionalSwitches{KeyExpiring: &off})
	})
	if _, err := exec(t, db, platform, ids.Replace(`INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,detail) VALUES(:s1,:a1,:u1,'other','key_expiring',1,E'Key\nabcd')`)); err != nil {
		t.Fatal(err)
	}
	noticeTx(t, db, func(tx pg.Tx) error { _, err := accounts.DispatchUserNotices(t.Context(), tx, q, mailer); return err })
	if got := mailAndClosed(t, db); got != "12" {
		t.Fatalf("mail and dispatched rows after the switch went off: %v", got)
	}
}

// TestNoticesAreNotMailedToTheDeactivated: a user or an account deactivated after a notice was written is not mailed,
// whatever their switch says, and the row is closed.
func TestNoticesAreNotMailedToTheDeactivated(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ name, deactivate string }{
		{"user", `UPDATE accounts.users SET status='disabled' WHERE id=:u1`},
		{"account", `UPDATE accounts.accounts SET status='disabled' WHERE id=:a1`},
	} {
		db, database, q, mailer := mailNode(t)
		if err := pgtest.Run(t.Context(), database.Superuser, ids.Replace(`INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,detail) VALUES(:s1,:a1,:u1,'later','key_expiring',1,E'Key\nabcd');`+c.deactivate)); err != nil {
			t.Fatal(err)
		}
		noticeTx(t, db, func(tx pg.Tx) error { _, err := accounts.DispatchUserNotices(t.Context(), tx, q, mailer); return err })
		if got := mailAndClosed(t, db); got != "01" {
			t.Errorf("%s deactivated: mail and dispatched rows %v, want none and one", c.name, got)
		}
	}
}
