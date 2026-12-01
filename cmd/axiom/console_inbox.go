package main

import (
	"context"
	"time"

	"axiom/internal/accounts"
	"axiom/internal/platform/consoleapi"
	"axiom/internal/platform/page"
)

// ListInbox lists the signed-in user's own notices, newest first, a page at a time.
func (c consoleAPI) ListInbox(ctx context.Context, r consoleapi.ListInboxRequestObject) (consoleapi.ListInboxResponseObject, error) {
	q := accounts.InboxQuery{Limit: pageSize(r.Params.Limit)}
	if r.Params.Unread != nil {
		q.Unread = *r.Params.Unread
	}
	if r.Params.Kind != nil {
		q.Kinds = *r.Params.Kind
	}
	if r.Params.Cursor != nil && *r.Params.Cursor != "" {
		cursor, err := page.ParseCursor(*r.Params.Cursor)
		if err != nil {
			return nil, err
		}
		q.After = &cursor
	}
	notices, next, err := c.accounts.Inbox(ctx, callOf(ctx).principal, q)
	if err != nil {
		return nil, err
	}
	list := consoleapi.InboxNoticeList{Data: make([]consoleapi.InboxNotice, len(notices))}
	for i, n := range notices {
		list.Data[i] = consoleapi.InboxNotice{Id: n.ID.TypeID(), Kind: n.Kind, Source: n.Source, Value: n.Value, At: n.At, ReadAt: n.ReadAt}
		if n.Detail != "" {
			list.Data[i].Detail = &notices[i].Detail
		}
	}
	if next != nil {
		cursor := next.String()
		list.NextCursor = &cursor
	}
	return consoleapi.ListInbox200JSONResponse(list), nil
}

// GetInboxUnread counts what the bell shows: unread notices and unread announcements.
func (c consoleAPI) GetInboxUnread(ctx context.Context, _ consoleapi.GetInboxUnreadRequestObject) (consoleapi.GetInboxUnreadResponseObject, error) {
	n, err := c.accounts.InboxUnread(ctx, callOf(ctx).principal, time.Now())
	if err != nil {
		return nil, err
	}
	return consoleapi.GetInboxUnread200JSONResponse{Notices: n.Notices, Announcements: n.Announcements}, nil
}

// MarkNoticeRead marks one of the user's notices read; a malformed ID and an unknown one are the same 404.
func (c consoleAPI) MarkNoticeRead(ctx context.Context, r consoleapi.MarkNoticeReadRequestObject) (consoleapi.MarkNoticeReadResponseObject, error) {
	id, err := accounts.ParseNoticeID(r.NoticeId)
	if err != nil {
		return nil, accounts.ErrNotFound
	}
	if err = c.accounts.MarkNoticeRead(ctx, callOf(ctx).principal, id); err != nil {
		return nil, err
	}
	return consoleapi.MarkNoticeRead204Response{}, nil
}

// MarkAllNoticesRead marks every notice the user's inbox shows as read.
func (c consoleAPI) MarkAllNoticesRead(ctx context.Context, _ consoleapi.MarkAllNoticesReadRequestObject) (consoleapi.MarkAllNoticesReadResponseObject, error) {
	n, err := c.accounts.MarkAllNoticesRead(ctx, callOf(ctx).principal)
	if err != nil {
		return nil, err
	}
	return consoleapi.MarkAllNoticesRead200JSONResponse{Changed: int(n)}, nil
}

// MarkAnnouncementRead marks one announcement of the user's site read by the user.
func (c consoleAPI) MarkAnnouncementRead(ctx context.Context, r consoleapi.MarkAnnouncementReadRequestObject) (consoleapi.MarkAnnouncementReadResponseObject, error) {
	id, err := accounts.ParseAnnouncementID(r.AnnouncementId)
	if err != nil {
		return nil, accounts.ErrNotFound
	}
	if err = c.accounts.MarkAnnouncementRead(ctx, callOf(ctx).principal, id, time.Now()); err != nil {
		return nil, err
	}
	return consoleapi.MarkAnnouncementRead204Response{}, nil
}

// MarkAllAnnouncementsRead marks every announcement the user's site shows as read by the user.
func (c consoleAPI) MarkAllAnnouncementsRead(ctx context.Context, _ consoleapi.MarkAllAnnouncementsReadRequestObject) (consoleapi.MarkAllAnnouncementsReadResponseObject, error) {
	n, err := c.accounts.MarkAllAnnouncementsRead(ctx, callOf(ctx).principal, time.Now())
	if err != nil {
		return nil, err
	}
	return consoleapi.MarkAllAnnouncementsRead200JSONResponse{Changed: int(n)}, nil
}
