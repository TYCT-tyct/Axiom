package accounts

import (
	"context"
	"fmt"
	"html"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/riverqueue/river"

	"axiom/internal/platform/mail"
	"axiom/internal/platform/pg"
)

// keyExpiryLead is how long before its expiry a key is reminded of it, and keyExpiryEvery how often the job looks.
const (
	keyExpiryLead  = 72 * time.Hour
	keyExpiryEvery = 10 * time.Minute
)

// RecordKeyExpiryNotices writes one key_expiring notice per active user of each account whose key expires within
// keyExpiryLead of now, and returns how many it wrote. A notice's source is the key and its expiry, so a key is
// reminded once per expiry value and an owner who moves the expiry is reminded of the new one; running it again changes
// nothing. A key is skipped when it cannot be used anyway (disabled, deleted, past its expiry), when its account or the
// user is not active, when the user turned the reminder off, and when it was made less than keyExpiryLead before its
// expiry: such a key was given a short life on purpose. The reminder is for the day the expiry is within reach, not for
// the day it was set, so a key moved to expire within three days is reminded at the next run.
//
// An unwritten notice uses up nothing: a user who turns the reminder on inside the window is still reminded.
// tx must hold the platform scope.
func RecordKeyExpiryNotices(ctx context.Context, tx pg.Tx, now time.Time) (int64, error) {
	tag, err := tx.Exec(ctx, `INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,detail)
 SELECT k.site_id,k.account_id,u.id,k.id::text||':'||k.expiry,'key_expiring',k.expiry,k.label
 FROM (SELECT k.id,k.site_id,k.account_id,floor(extract(epoch FROM k.expires_at))::bigint AS expiry,
        regexp_replace(k.name,'[[:cntrl:]]','','g')||E'\n'||k.last4 AS label
       FROM accounts.api_keys k
       WHERE k.deleted_at IS NULL AND k.status='active' AND k.expires_at>$1::timestamptz AND k.expires_at<=$1::timestamptz+make_interval(secs=>$2)
        AND k.created_at<k.expires_at-make_interval(secs=>$2)) k
 JOIN accounts.accounts a ON a.id=k.account_id AND a.status='active'
 JOIN accounts.users u ON u.site_id=k.site_id AND u.account_id=k.account_id AND u.status='active'
 LEFT JOIN accounts.notification_preferences p ON p.user_id=u.id
 WHERE coalesce(p.key_expiring,$3)
 ON CONFLICT(user_id,kind,source) DO NOTHING`, now, keyExpiryLead.Seconds(), notificationDefaults().KeyExpiring)
	if err != nil {
		return 0, fmt.Errorf("record key expiry notices: %w", err)
	}
	return tag.RowsAffected(), nil
}

type keyExpiryArgs struct{}

func (keyExpiryArgs) Kind() string { return "accounts.key_expiry_notices" }
func (keyExpiryArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: pg.QueueNotifications, MaxAttempts: 1}
}

// RegisterKeyExpiryNotices adds the reminder job to queue, before it starts: every ten minutes, on whichever node
// leads the queue, the keys that are within three days of their expiry get their reminders. A failed run is logged and
// not retried, because the next one comes soon and writes whatever this one did not. scope is the platform's, which
// only cmd/ builds.
func RegisterKeyExpiryNotices(db *pg.DB, scope pg.Scope, queue *pg.Queue, logger *slog.Logger) error {
	work := func(ctx context.Context, _ *river.Job[keyExpiryArgs]) error {
		err := db.Tx(ctx, scope, func(tx pg.Tx) error {
			_, err := RecordKeyExpiryNotices(ctx, tx, time.Now())
			return err
		})
		if err != nil {
			logger.ErrorContext(ctx, "accounts: the key expiry reminders were not written", "err", err)
		}
		return nil
	}
	if err := river.AddWorkerSafely(queue.Workers(), river.WorkFunc(work)); err != nil {
		return fmt.Errorf("accounts: %w", err)
	}
	queue.Every(keyExpiryEvery, func() river.JobArgs { return keyExpiryArgs{} })
	return nil
}

// stripControl drops the control characters a mail header or a line of text must not carry.
func stripControl(s string) string {
	return strings.Map(func(r rune) rune {
		if r < ' ' || r == 127 {
			return -1
		}
		return r
	}, s)
}

// keyNoticeMail is the mail of a key_expiring or key_leaked notice, and false for any other kind. It names the key by
// its name and last four characters, which are all the notice holds of it, and links to the key list on the site's
// console domain when the site has one. The detail is the key's name, its last four characters and, for a leak, the
// address it was found at, one to a line.
func keyNoticeMail(n userNotice, brand, title string) (mail.Message, bool) {
	if n.Kind != "key_expiring" && n.Kind != "key_leaked" {
		return mail.Message{}, false
	}
	parts := strings.SplitN(n.Detail, "\n", 3)
	for len(parts) < 3 {
		parts = append(parts, "")
	}
	name, last4, found := stripControl(parts[0]), stripControl(parts[1]), stripControl(parts[2])
	zh := n.language == "zh"
	label := func(en, zhLabel string) string {
		if zh {
			return zhLabel + "："
		}
		return en + ": "
	}
	keyLine := label("Key", "Key") + name + " (…" + last4 + ")"
	if zh {
		keyLine = label("Key", "Key") + name + "（…" + last4 + "）"
	}
	lines := []string{title, keyLine}
	switch n.Kind {
	case "key_expiring":
		lines = append(lines, label("Expires", "到期时间")+keyExpiryText(n.Value, zh))
		lines = append(lines, pick(zh, "After this time the key stops working. Extend its expiry or create a replacement before then.", "到期后该 Key 将无法使用，请在此之前延长有效期或创建替换的 Key。"))
	case "key_leaked":
		if found != "" {
			lines = append(lines, label("Found at", "发现位置")+found)
		}
		lines = append(lines, pick(zh, "Anyone who can see it can use it. We have not disabled it: disable or delete it now and create a replacement.", "任何能看到它的人都可以使用它。我们尚未停用它：请立即停用或删除，并创建新的 Key。"))
	}
	text := brand + "\n\n" + strings.Join(lines, "\n")
	var body strings.Builder
	for _, l := range append([]string{brand}, lines...) {
		body.WriteString("<p>" + html.EscapeString(l) + "</p>")
	}
	if n.console != "" {
		link := "https://" + n.console + "/console/keys"
		text += "\n" + label("Manage keys", "管理 Key") + link
		body.WriteString("<p>" + html.EscapeString(label("Manage keys", "管理 Key")) + `<a href="` + html.EscapeString(link) + `">` + html.EscapeString(link) + "</a></p>")
	}
	return mail.Message{To: n.email, Subject: noticeSubject(brand, title, name), Text: text, HTML: body.String()}, true
}

func pick(zh bool, en, zhText string) string {
	if zh {
		return zhText
	}
	return en
}

// keyExpiryText is the expiry, stored as Unix seconds, in the reader's language and in UTC: a notice does not know the
// reader's time zone, so the zone is written out.
func keyExpiryText(unix string, zh bool) string {
	seconds, err := strconv.ParseInt(unix, 10, 64)
	if err != nil {
		return ""
	}
	t := time.Unix(seconds, 0).UTC()
	if zh {
		return fmt.Sprintf("%d年%d月%d日 %02d:%02d UTC", t.Year(), int(t.Month()), t.Day(), t.Hour(), t.Minute())
	}
	return t.Format("2 Jan 2006, 15:04") + " UTC"
}
