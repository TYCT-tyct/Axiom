package accounts

import (
	"errors"
	"strings"
	"testing"
)

func TestHelpLinkCheck(t *testing.T) {
	long := "https://example.com/" + strings.Repeat("a", 481)
	for _, c := range []struct {
		name, link string
		ok         bool
	}{
		{"unset", "", true},
		{"https", "https://docs.example.com/start?x=1#top", true},
		{"mailto", "mailto:help@example.com", true},
		{"mailto with subject", "mailto:help@example.com?subject=Hello", true},
		{"500 characters", long[:500], true},
		{"501 characters", long[:500] + "a", false},
		{"http", "http://example.com", false},
		{"javascript", "javascript:alert(1)", false},
		{"data", "data:text/html,x", false},
		{"relative", "/docs", false},
		{"no host", "https://", false},
		{"no host with path", "https:///docs", false},
		{"credentials", "https://user:pass@example.com", false},
		{"uppercase scheme", "HTTPS://example.com", false},
		{"space", "https://example.com/a b", false},
		{"control character", "https://example.com/a\x00b", false},
		{"mailto without address", "mailto:", false},
		{"mailto without domain", "mailto:help@", false},
		{"mailto without local part", "mailto:@example.com", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			err := HelpLinks{Docs: c.link}.Check()
			if (err == nil) != c.ok {
				t.Fatalf("Check(%q) = %v, want ok=%v", c.link, err, c.ok)
			}
			if err != nil {
				if e := (*SettingError)(nil); !errors.As(err, &e) || e.Field != "help_links/docs_url" {
					t.Fatalf("error = %#v, want a *SettingError on help_links/docs_url", err)
				}
			}
		})
	}
}

func TestHelpLinkFieldNames(t *testing.T) {
	for field, links := range map[string]HelpLinks{
		"help_links/status_url":  {Status: "ftp://x"},
		"help_links/contact_url": {Contact: "ftp://x"},
	} {
		err := links.Check()
		if e := (*SettingError)(nil); !errors.As(err, &e) || e.Field != field {
			t.Fatalf("Check = %#v, want a *SettingError on %s", err, field)
		}
	}
}
