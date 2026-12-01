package accounts

import (
	"net/url"
	"strings"
	"unicode"
)

// HelpLinks are where the console's help menu sends a site's users. An empty link is not set; a link is https:// or
// mailto: and at most maxHelpLink characters, the same the table keeps (00061_site_help_links.sql).
type HelpLinks struct{ Docs, Status, Contact string }

const maxHelpLink = 500

// Check reports the first link that is not an address the menu may open.
func (h HelpLinks) Check() error {
	for _, l := range []struct{ field, link string }{
		{"help_links/docs_url", h.Docs}, {"help_links/status_url", h.Status}, {"help_links/contact_url", h.Contact},
	} {
		if l.link != "" && !helpLinkOK(l.link) {
			return &SettingError{l.field, "must be an https:// address or a mailto: address of at most 500 characters"}
		}
	}
	return nil
}

// helpLinkOK is true for an https address with a host and no credentials, or a mailto address with a local part and a
// domain. The console opens the address for the site's users, so anything that could run script or carry a login is
// refused.
func helpLinkOK(link string) bool {
	if len(link) > maxHelpLink || strings.ContainsFunc(link, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) {
		return false
	}
	u, err := url.Parse(link)
	if err != nil {
		return false
	}
	switch {
	case strings.HasPrefix(link, "https://"):
		return u.Host != "" && u.User == nil
	case strings.HasPrefix(link, "mailto:"):
		address, _, _ := strings.Cut(u.Opaque, "?")
		local, domain, found := strings.Cut(address, "@")
		return found && local != "" && domain != ""
	}
	return false
}
