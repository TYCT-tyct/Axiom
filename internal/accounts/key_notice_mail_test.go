package accounts

import (
	"strconv"
	"strings"
	"testing"
	"time"
)

// TestKeyNoticeMail: the key reminders name the key by its name and last four characters, show the date in the reader's
// language, link to the key list on the site's console domain, and carry nothing that could be used as a key.
func TestKeyNoticeMail(t *testing.T) {
	t.Parallel()
	expiry := strconv.FormatInt(time.Date(2026, 12, 4, 15, 30, 0, 0, time.UTC).Unix(), 10)
	base := userNotice{Value: "0", Currency: "CNY", brand: "Site", email: "user@example.com", console: "console.example", preferences: NotificationPreferences{}}
	for _, c := range []struct {
		name     string
		kind     string
		value    string
		detail   string
		language string
		subject  string
		contains []string
	}{
		{
			"expiring en", "key_expiring", expiry, "CI deploy\nAb12", "en", "Site — API key expiring soon (CI deploy)",
			[]string{"Key: CI deploy (…Ab12)", "Expires: 4 Dec 2026, 15:30 UTC", "https://console.example/console/keys"},
		},
		{
			"expiring zh", "key_expiring", expiry, "CI deploy\nAb12", "zh", "Site — Key 即将到期 (CI deploy)",
			[]string{"Key：CI deploy（…Ab12）", "到期时间：2026年12月4日 15:30 UTC", "https://console.example/console/keys"},
		},
		{
			"leaked en", "key_leaked", "0", "CI deploy\nAb12\ngithub.com/o/r/blob/1/x.txt", "en", "Site — API key found in public (CI deploy)",
			[]string{"Key: CI deploy (…Ab12)", "Found at: github.com/o/r/blob/1/x.txt", "have not disabled it", "https://console.example/console/keys"},
		},
		{
			"leaked zh", "key_leaked", "0", "CI deploy\nAb12\ngithub.com/o/r/blob/1/x.txt", "zh", "Site — Key 已在公开位置发现 (CI deploy)",
			[]string{"发现位置：github.com/o/r/blob/1/x.txt", "尚未停用", "https://console.example/console/keys"},
		},
	} {
		n := base
		n.Kind, n.Value, n.Detail, n.language = c.kind, c.value, c.detail, c.language
		m := noticeMail(n)
		if m.Subject != c.subject {
			t.Errorf("%s: subject %q, want %q", c.name, m.Subject, c.subject)
		}
		for _, want := range c.contains {
			if !strings.Contains(m.Text, want) {
				t.Errorf("%s: text lacks %q:\n%s", c.name, want, m.Text)
			}
		}
		if strings.Contains(m.Text, "CNY") || strings.Contains(m.Text, "0.000000000") || !strings.Contains(m.HTML, `<a href="https://console.example/console/keys">`) {
			t.Errorf("%s: text or HTML wrong:\n%s\n%s", c.name, m.Text, m.HTML)
		}
	}
}

// TestKeyNoticeMailOmitsWhatItCannotTrust: without a console domain there is no link, and markup in a key's name or in
// the reported address is escaped in the HTML.
func TestKeyNoticeMailOmitsWhatItCannotTrust(t *testing.T) {
	t.Parallel()
	n := userNotice{Kind: "key_leaked", Value: "0", Detail: "<b>x</b>\nAb12\nexample.com/<script>", language: "en", brand: "Site", email: "user@example.com"}
	m := noticeMail(n)
	if strings.Contains(m.Text, "https://") || strings.Contains(m.HTML, "<a ") {
		t.Errorf("a link without a console domain:\n%s", m.Text)
	}
	if strings.Contains(m.HTML, "<b>") || strings.Contains(m.HTML, "<script>") {
		t.Errorf("markup left in the HTML: %s", m.HTML)
	}
}

// TestKeyNoticesFollowTheirSwitches: each kind is sent only to a user whose switch for it is on.
func TestKeyNoticesFollowTheirSwitches(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		kind string
		set  func(*NotificationPreferences)
	}{
		{"key_expiring", func(p *NotificationPreferences) { p.KeyExpiring = true }},
		{"key_leaked", func(p *NotificationPreferences) { p.KeyLeak = true }},
	} {
		var p NotificationPreferences
		if noticeEnabled(c.kind, p) {
			t.Errorf("%s is sent with its switch off", c.kind)
		}
		c.set(&p)
		if !noticeEnabled(c.kind, p) {
			t.Errorf("%s is not sent with its switch on", c.kind)
		}
	}
}
