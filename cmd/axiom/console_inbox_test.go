package main

import (
	"net/http"
	"strings"
	"testing"

	"axiom/internal/platform/consoleapi"
)

// inboxPage is an owner's console with two notices and one announcement, read as a page does.
type inboxPage struct {
	t *testing.T
	f consoleFixture
	s session
}

func newInboxPage(t *testing.T) inboxPage {
	t.Helper()
	f := passwordConsole(t)
	f.run(
		`INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,at)
		 SELECT site_id,account_id,id,'a','top_up',5,now()-interval '2 minutes' FROM accounts.users`,
		`INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,at)
		 SELECT site_id,account_id,id,'b','low_balance',1,now()-interval '1 minute' FROM accounts.users`,
		`INSERT INTO accounts.announcements(id,site_id,title,body,starts_at,ends_at)
		 SELECT uuidv7(),id,'Maintenance','Tonight',now()-interval '1 hour',now()+interval '1 hour' FROM accounts.sites`,
	)
	return inboxPage{t: t, f: f, s: f.owner()}
}

func (p inboxPage) list(query string) consoleapi.InboxNoticeList {
	p.t.Helper()
	rec := p.f.do(http.MethodGet, "/inbox"+query, "", as(p.s))
	expect(p.t, "list inbox "+query, rec, http.StatusOK, "")
	var out consoleapi.InboxNoticeList
	decode(p.t, rec, &out)
	return out
}

func (p inboxPage) unread() consoleapi.InboxUnread {
	p.t.Helper()
	rec := p.f.do(http.MethodGet, "/inbox/unread", "", as(p.s))
	expect(p.t, "unread", rec, http.StatusOK, "")
	var out consoleapi.InboxUnread
	decode(p.t, rec, &out)
	return out
}

func (p inboxPage) announcements() consoleapi.AnnouncementList {
	p.t.Helper()
	rec := p.f.do(http.MethodGet, "/announcements", "", as(p.s))
	expect(p.t, "announcements", rec, http.StatusOK, "")
	var out consoleapi.AnnouncementList
	decode(p.t, rec, &out)
	return out
}

// TestConsoleInbox lists the notices newest first with the unread counts, marks one and all, and filters and pages.
func TestConsoleInbox(t *testing.T) {
	t.Parallel()
	p := newInboxPage(t)
	all := p.list("")
	if len(all.Data) != 2 || all.Data[0].Kind != "low_balance" || all.Data[1].Kind != "top_up" {
		t.Fatalf("newest first: %+v", all.Data)
	}
	if got := p.unread(); got.Notices != 2 || got.Announcements != 1 {
		t.Fatalf("unread %+v, want 2 notices and 1 announcement", got)
	}
	top := all.Data[1].Id
	expect(t, "csrf", p.f.do(http.MethodPost, "/inbox/"+top+"/read", "", as(p.s), header("X-CSRF-Token", "wrong")), http.StatusForbidden, consoleapi.ErrorCodeOriginRejected)
	expect(t, "mark", p.f.do(http.MethodPost, "/inbox/"+top+"/read", "", as(p.s)), http.StatusNoContent, "")
	expect(t, "mark again", p.f.do(http.MethodPost, "/inbox/"+top+"/read", "", as(p.s)), http.StatusNoContent, "")
	expect(t, "unknown", p.f.do(http.MethodPost, "/inbox/ntc_00000000000000000000000000/read", "", as(p.s)), http.StatusNotFound, "")
	expect(t, "malformed", p.f.do(http.MethodPost, "/inbox/nope/read", "", as(p.s)), http.StatusNotFound, "")
	rec := p.f.do(http.MethodPost, "/inbox/read-all", "", as(p.s))
	expect(t, "read all", rec, http.StatusOK, "")
	if got := p.unread(); got.Notices != 0 {
		t.Errorf("after read all: %+v", got)
	}
}

// TestConsoleInboxNewLocationHasNoNetwork: the response for a new-location notice carries the place (unknown on a node
// without a location database) and nothing of the stored /24 or /48 network.
func TestConsoleInboxNewLocationHasNoNetwork(t *testing.T) {
	t.Parallel()
	p := newInboxPage(t)
	p.f.run(`INSERT INTO accounts.user_notices(site_id,account_id,user_id,source,kind,value,detail,at)
		 SELECT site_id,account_id,id,'c','new_location',0,'198.51.100.0/24',now() FROM accounts.users`)
	rec := p.f.do(http.MethodGet, "/inbox?kind=new_location", "", as(p.s))
	expect(t, "list new location", rec, http.StatusOK, "")
	if strings.Contains(rec.Body.String(), "198.51.100") {
		t.Fatalf("the response carries the network: %s", rec.Body)
	}
	var out consoleapi.InboxNoticeList
	decode(t, rec, &out)
	if len(out.Data) != 1 || out.Data[0].Detail != nil || out.Data[0].Location == nil ||
		*out.Data[0].Location.Zh != "未知" || *out.Data[0].Location.En != "Unknown" {
		t.Fatalf("notice %+v, want no detail and the unknown place", out.Data)
	}
}

// TestConsoleInboxFilters narrows the list by read state and kind, pages it, and refuses a bad kind or cursor.
func TestConsoleInboxFilters(t *testing.T) {
	t.Parallel()
	p := newInboxPage(t)
	top := p.list("").Data[1].Id
	expect(t, "mark", p.f.do(http.MethodPost, "/inbox/"+top+"/read", "", as(p.s)), http.StatusNoContent, "")
	if got := p.list("?unread=true"); len(got.Data) != 1 || got.Data[0].Kind != "low_balance" {
		t.Errorf("unread filter: %+v", got.Data)
	}
	if got := p.list("?kind=top_up&kind=factor_changed"); len(got.Data) != 1 || got.Data[0].ReadAt == nil {
		t.Errorf("kind filter keeps the read mark: %+v", got.Data)
	}
	if first := p.list("?limit=1"); len(first.Data) != 1 || first.NextCursor == nil || len(p.list("?limit=1&cursor="+*first.NextCursor).Data) != 1 {
		t.Errorf("paging: %+v", first)
	}
	expect(t, "bad kind", p.f.do(http.MethodGet, "/inbox?kind=Top-Up", "", as(p.s)), http.StatusBadRequest, "")
	expect(t, "bad cursor", p.f.do(http.MethodGet, "/inbox?cursor=x", "", as(p.s)), http.StatusBadRequest, "")
}

// TestConsoleInboxHidesAKindTheUserSwitchedOff: the preference's list of kinds leaves them out of the list and the count.
func TestConsoleInboxHidesAKindTheUserSwitchedOff(t *testing.T) {
	t.Parallel()
	p := newInboxPage(t)
	prefs := `{"low_balance":true,"top_up":true,"factor_changed":true,"threshold":"0","webhook_url":"","language":"en","inbox_off":["low_balance"]}`
	expect(t, "hide a kind", p.f.do(http.MethodPut, "/notification-preferences", prefs, as(p.s)), http.StatusOK, "")
	if got := p.list(""); len(got.Data) != 1 || got.Data[0].Kind != "top_up" {
		t.Errorf("hidden kind listed: %+v", got.Data)
	}
	if got := p.unread(); got.Notices != 1 {
		t.Errorf("hidden kind counted: %+v", got)
	}
}

// TestConsoleAnnouncementReads: an announcement is unread until the user marks it, and only one the site shows can be.
func TestConsoleAnnouncementReads(t *testing.T) {
	t.Parallel()
	p := newInboxPage(t)
	list := p.announcements()
	if len(*list.Data) != 1 || (*list.Data)[0].ReadAt != nil {
		t.Fatalf("announcements before a mark: %+v", list.Data)
	}
	id := *(*list.Data)[0].Id
	expect(t, "mark announcement", p.f.do(http.MethodPost, "/announcements/"+id+"/read", "", as(p.s)), http.StatusNoContent, "")
	expect(t, "unknown announcement", p.f.do(http.MethodPost, "/announcements/ann_00000000000000000000000000/read", "", as(p.s)), http.StatusNotFound, "")
	if read := p.announcements(); (*read.Data)[0].ReadAt == nil || p.unread().Announcements != 0 {
		t.Errorf("announcement read mark: %+v, unread %+v", read.Data, p.unread())
	}
	expect(t, "read all", p.f.do(http.MethodPost, "/announcements/read-all", "", as(p.s)), http.StatusOK, "")
}
