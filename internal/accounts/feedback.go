package accounts

import (
	"context"
	"fmt"
	"net/netip"
	"strconv"
	"time"
	"uuid"

	"axiom/internal/platform/clientip"
	"axiom/internal/platform/pg"
)

// The kinds of feedback the models pages send (docs/domains/model-pages.md「反馈」).
const (
	FeedbackModel    = "model"
	FeedbackLanguage = "language"
	FeedbackData     = "data"
)

// feedbackPerHour is how many pieces of feedback one network may send a site in a clock hour: more than a person writes,
// few enough that a script cannot bury the real ones.
const feedbackPerHour = 10

// Feedback is one piece of feedback. Account is the zero ID when the sender was not signed in; Page and Model are empty
// when not given.
type Feedback struct {
	ID      uuid.UUID
	At      time.Time
	Site    SiteID
	Account AccountID
	Kind    string
	Text    string
	Page    string
	Model   string
}

// SendFeedback stores f for its site, refusing it with *TooManyAttempts when ip's network (clientip.Group) has spent
// its feedbackPerHour in this clock hour (feedbackWait). The limit is counted where the attempts before sign-in are, in the shared store under the
// network's keyed hash, so no address is kept with the feedback. The table refuses a kind, text, page or model the
// contract would.
func (s *Service) SendFeedback(ctx context.Context, f Feedback, ip netip.Addr) error {
	if wait := s.feedbackWait(ctx, f.Site, ip); wait > 0 {
		return &TooManyAttempts{RetryAfter: wait}
	}
	return s.db.Tx(ctx, pg.SiteScope(uuid.UUID(f.Site)), func(tx pg.Tx) error {
		var account *uuid.UUID
		if f.Account != (AccountID{}) {
			id := uuid.UUID(f.Account)
			account = &id
		}
		_, err := tx.Exec(ctx, `INSERT INTO accounts.feedback (id, site_id, account_id, kind, text, page, model_id)
 VALUES ($1, $2, $3, $4, $5, nullif($6, ''), nullif($7, ''))`,
			uuid.NewV7(), uuid.UUID(f.Site), account, f.Kind, f.Text, f.Page, f.Model)
		if err != nil {
			return fmt.Errorf("accounts: store the feedback: %w", err)
		}
		return nil
	})
}

// feedbackWait spends one of ip's network's feedback on site in the current clock hour (UTC) and returns 0, or spends
// none and returns how long until the next hour. Each hour is its own bucket of feedbackPerHour that refills only after
// an hour, so no bucket gives one back before its hour is over: at most feedbackPerHour in any clock hour, however they
// are spread over it.
func (s *Service) feedbackWait(ctx context.Context, site SiteID, ip netip.Addr) time.Duration {
	network := clientip.Group(ip)
	now := s.attemptNow()
	hour := now.Truncate(time.Hour)
	limit := loginLimit[feedbackHour]{
		bucket: s.guards.feedback, key: feedbackHour{siteIP{site, network}, hour.Unix()}, site: site, kind: feedbackKind,
		value: network.String() + "@" + strconv.FormatInt(hour.Unix(), 10), size: feedbackPerHour, per: time.Hour,
	}
	if _, wait := takeAttempt(s, ctx, limit); wait > 0 {
		return min(wait, hour.Add(time.Hour).Sub(now))
	}
	return 0
}

// feedbackHour is one network's feedback on a site in the clock hour starting at the Unix second hour.
type feedbackHour struct {
	siteIP
	hour int64
}

// FeedbackQuery picks a page of feedback, newest first: of one site or all (Site zero), of one kind or all (Kind
// empty), before the ID of the last one of the previous page (zero for the first). An ID is a UUIDv7 made when the
// feedback was stored, so its order is the time order.
type FeedbackQuery struct {
	Site     SiteID
	Kind     string
	Before   uuid.UUID
	PageSize int
}

// ListFeedback reads a page of feedback in tx, which must hold the platform scope; more tells whether more remain.
func ListFeedback(ctx context.Context, tx pg.Tx, q FeedbackQuery) (page []Feedback, more bool, err error) {
	var site *uuid.UUID
	if q.Site != (SiteID{}) {
		id := uuid.UUID(q.Site)
		site = &id
	}
	var before *uuid.UUID
	if q.Before != uuid.Nil() {
		before = &q.Before
	}
	rows, err := tx.Query(ctx, `SELECT id, at, site_id, account_id, kind, text, coalesce(page, ''), coalesce(model_id, '')
 FROM accounts.feedback
 WHERE ($1::uuid IS NULL OR site_id = $1) AND ($2 = '' OR kind = $2) AND ($3::uuid IS NULL OR id < $3)
 ORDER BY id DESC LIMIT $4`, site, q.Kind, before, q.PageSize+1)
	if err != nil {
		return nil, false, fmt.Errorf("accounts: list the feedback: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var f Feedback
		var siteID uuid.UUID
		var account *uuid.UUID
		if err := rows.Scan(&f.ID, &f.At, &siteID, &account, &f.Kind, &f.Text, &f.Page, &f.Model); err != nil {
			return nil, false, err
		}
		f.Site = SiteID(siteID)
		if account != nil {
			f.Account = AccountID(*account)
		}
		page = append(page, f)
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	if more = len(page) > q.PageSize; more {
		page = page[:q.PageSize]
	}
	return page, more, nil
}
