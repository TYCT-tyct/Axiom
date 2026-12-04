package accounts

import (
	"context"
	"fmt"
	"net/netip"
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

// feedbackPerHour is how many pieces of feedback one network may send a site in an hour: more than a person writes,
// few enough that a script cannot bury the real ones.
const feedbackPerHour = 10

// FeedbackLimited is a network that sent feedbackPerHour pieces in the last hour; Wait is until the oldest of them is an
// hour old.
type FeedbackLimited struct{ Wait time.Duration }

func (*FeedbackLimited) Error() string {
	return "accounts: too much feedback from this network; try again later"
}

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

// SendFeedback stores f for its site from ip, refusing it with *FeedbackLimited when the address's network already sent
// feedbackPerHour in the last hour. The network's advisory lock makes the count and the insert one step, so concurrent
// requests never pass the limit together. The table refuses a kind, text, page or model the contract would.
func (s *Service) SendFeedback(ctx context.Context, f Feedback, ip netip.Addr) error {
	network := clientip.Group(ip)
	return s.db.Tx(ctx, pg.SiteScope(uuid.UUID(f.Site)), func(tx pg.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('accounts.feedback:' || $1::text || $2::text, 0))`,
			uuid.UUID(f.Site), network.String()); err != nil {
			return fmt.Errorf("accounts: lock the network's feedback: %w", err)
		}
		var sent int
		var wait float64
		if err := tx.QueryRow(ctx, `SELECT count(*), coalesce(extract(epoch FROM min(at) + interval '1 hour' - clock_timestamp()), 0)
 FROM accounts.feedback WHERE site_id = $1 AND network = $2::inet AND at > clock_timestamp() - interval '1 hour'`,
			uuid.UUID(f.Site), network.String()).Scan(&sent, &wait); err != nil {
			return fmt.Errorf("accounts: count the network's feedback: %w", err)
		}
		if sent >= feedbackPerHour {
			return &FeedbackLimited{Wait: time.Duration(wait * float64(time.Second))}
		}
		var account *uuid.UUID
		if f.Account != (AccountID{}) {
			id := uuid.UUID(f.Account)
			account = &id
		}
		_, err := tx.Exec(ctx, `INSERT INTO accounts.feedback (id, site_id, account_id, network, kind, text, page, model_id)
 VALUES ($1, $2, $3, $4::inet, $5, $6, nullif($7, ''), nullif($8, ''))`,
			uuid.NewV7(), uuid.UUID(f.Site), account, network.String(), f.Kind, f.Text, f.Page, f.Model)
		if err != nil {
			return fmt.Errorf("accounts: store the feedback: %w", err)
		}
		return nil
	})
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
