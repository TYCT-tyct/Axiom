package accounts

import (
	"context"
	"crypto/rand"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/page"
	"axiom/internal/platform/pg"
)

// Operators' registration codes (docs/domains/accounts.md「邀请关系」): a code admits registrations on the site, up to
// its uses and until its expiry or revocation, and names no inviter.
const (
	// registrationCodeChars is 120 random bits in recoveryAlphabet; a user's invite code is 16, so the length says
	// which kind a typed code is.
	registrationCodeChars = 24
	registrationCodeBytes = 15
	registrationCodeShown = 4
	registrationNoteMax   = 100
	registrationUsesMax   = 100_000
)

// RegistrationCodeID is an operator's registration code's ID.
type RegistrationCodeID uuid.UUID

// TypeID writes the ID as the API shows it.
func (id RegistrationCodeID) TypeID() string { return registrationCodePrefix.Encode(uuid.UUID(id)) }

// ParseRegistrationCodeID reads what TypeID writes; anything else is ErrNotFound, like an unknown code.
func ParseRegistrationCodeID(s string) (RegistrationCodeID, error) {
	id, err := registrationCodePrefix.Decode(s)
	if err != nil {
		return RegistrationCodeID{}, ErrNotFound
	}
	return RegistrationCodeID(id), nil
}

// RegistrationCode is an operator's code as the admin lists it. Code, the text itself, is set only by
// CreateRegistrationCode: only its hash and Prefix are stored.
type RegistrationCode struct {
	ID        RegistrationCodeID
	Prefix    string
	Code      string
	Note      string
	Uses      int
	MaxUses   *int // nil: unlimited
	ExpiresAt *time.Time
	CreatedAt time.Time
	Revoked   bool
}

// NewRegistrationCode is what an operator sets on a new code.
type NewRegistrationCode struct {
	Note      string
	MaxUses   *int
	ExpiresAt *time.Time
}

func (n NewRegistrationCode) check(now time.Time) error {
	switch {
	case utf8.RuneCountInString(n.Note) > registrationNoteMax:
		return &SettingError{"note", fmt.Sprintf("must have at most %d characters", registrationNoteMax)}
	case n.MaxUses != nil && (*n.MaxUses < 1 || *n.MaxUses > registrationUsesMax):
		return &SettingError{"max_uses", fmt.Sprintf("must be from 1 to %d", registrationUsesMax)}
	case n.ExpiresAt != nil && !n.ExpiresAt.After(now):
		return &SettingError{"expires_at", "must be in the future"}
	}
	return nil
}

// CreateRegistrationCode makes a code for site and records it, in the caller's transaction: the code, the audit entry
// and the caller's idempotency claim commit together. The returned code's Code is the only copy of the text.
func (s *Service) CreateRegistrationCode(ctx context.Context, tx pg.Tx, actor audit.Actor, site SiteID, n NewRegistrationCode, reason string) (RegistrationCode, error) {
	if err := n.check(s.now()); err != nil {
		return RegistrationCode{}, err
	}
	random := make([]byte, registrationCodeBytes)
	_, _ = rand.Read(random) // crypto/rand.Read never fails
	text := recoveryAlphabet.EncodeToString(random)
	hash := recoveryHash(text)
	c := RegistrationCode{
		ID: RegistrationCodeID(uuid.NewV7()), Prefix: text[:registrationCodeShown], Code: groups(text),
		Note: n.Note, MaxUses: n.MaxUses, ExpiresAt: n.ExpiresAt,
	}
	var maxUses *int32
	if n.MaxUses != nil {
		maxUses = new(int32(*n.MaxUses)) // #nosec G115 -- check bounds it to 100000
	}
	created, err := s.queries.InsertRegistrationCode(ctx, tx, InsertRegistrationCodeParams{
		ID: uuid.UUID(c.ID), SiteID: uuid.UUID(site), CodeHash: hash[:], Prefix: c.Prefix, Note: n.Note,
		MaxUses: maxUses, ExpiresAt: n.ExpiresAt,
	})
	if err != nil {
		return RegistrationCode{}, fmt.Errorf("write the registration code: %w", err)
	}
	c.CreatedAt = created.Time
	return c, audit.Record(ctx, tx, audit.Event{
		Actor: actor, Action: "registration_code.create", Reason: reason,
		Target: registrationCodeTarget(site, c.ID),
		Detail: map[string]any{"prefix": c.Prefix, "note": n.Note, "max_uses": n.MaxUses, "expires_at": n.ExpiresAt},
	})
}

// RegistrationCodes is a page of the site's codes, newest first, and the cursor of the next page when there is one.
func (s *Service) RegistrationCodes(ctx context.Context, tx pg.Tx, site SiteID, after *page.Cursor, limit int) ([]RegistrationCode, *page.Cursor, error) {
	limit = min(max(limit, 1), 200)
	params := ListRegistrationCodesParams{SiteID: uuid.UUID(site), PageSize: int32(limit + 1)} // #nosec G115 -- clamped to 200
	if after != nil {
		params.AfterAt, params.AfterID = &after.At, after.ID
	}
	rows, err := s.queries.ListRegistrationCodes(ctx, tx, params)
	if err != nil {
		return nil, nil, fmt.Errorf("list the registration codes: %w", err)
	}
	codes := make([]RegistrationCode, 0, min(len(rows), limit))
	for _, r := range rows[:min(len(rows), limit)] {
		codes = append(codes, registrationCodeOf(RegistrationCodeRow(r)))
	}
	if len(rows) <= limit {
		return codes, nil, nil
	}
	last := codes[len(codes)-1]
	return codes, &page.Cursor{At: last.CreatedAt, ID: uuid.UUID(last.ID)}, nil
}

// RevokeRegistrationCode stops site's code admitting registrations and records it. Revoking is final; a revoked code
// is answered as it is, without another entry. An unknown code, or another site's, is ErrNotFound.
func (s *Service) RevokeRegistrationCode(ctx context.Context, tx pg.Tx, actor audit.Actor, site SiteID, id RegistrationCodeID, reason string) (RegistrationCode, error) {
	revoked, err := s.queries.RevokeRegistrationCode(ctx, tx, RevokeRegistrationCodeParams{ID: uuid.UUID(id), SiteID: uuid.UUID(site)})
	if err != nil {
		return RegistrationCode{}, fmt.Errorf("revoke the registration code: %w", err)
	}
	if len(revoked) == 1 {
		c := registrationCodeOf(RegistrationCodeRow(revoked[0]))
		return c, audit.Record(ctx, tx, audit.Event{
			Actor: actor, Action: "registration_code.revoke", Reason: reason, Target: registrationCodeTarget(site, id),
			Detail: map[string]any{"prefix": c.Prefix, "uses": c.Uses},
		})
	}
	rows, err := s.queries.RegistrationCode(ctx, tx, RegistrationCodeParams{ID: uuid.UUID(id), SiteID: uuid.UUID(site)})
	if err != nil {
		return RegistrationCode{}, fmt.Errorf("read the registration code: %w", err)
	}
	if len(rows) == 0 {
		return RegistrationCode{}, ErrNotFound
	}
	return registrationCodeOf(rows[0]), nil
}

func registrationCodeTarget(site SiteID, id RegistrationCodeID) audit.Target {
	return audit.Target{Module: "accounts", Kind: "registration_code", ID: id.TypeID(), Site: uuid.UUID(site)}
}

func registrationCodeOf(r RegistrationCodeRow) RegistrationCode {
	c := RegistrationCode{
		ID: RegistrationCodeID(r.ID), Prefix: r.Prefix, Note: r.Note, Uses: int(r.Uses), ExpiresAt: r.ExpiresAt,
		CreatedAt: r.CreatedAt.Time, Revoked: r.RevokedAt != nil,
	}
	if r.MaxUses != nil {
		c.MaxUses = new(int(*r.MaxUses))
	}
	return c
}

// groups writes a code in hyphenated groups of four, as the admin shows it; registration ignores the hyphens.
func groups(code string) string {
	parts := make([]string, 0, len(code)/4)
	for i := 0; i < len(code); i += 4 {
		parts = append(parts, code[i:min(i+4, len(code))])
	}
	return strings.Join(parts, "-")
}
