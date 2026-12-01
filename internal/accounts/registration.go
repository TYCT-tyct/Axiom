package accounts

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"errors"
	"fmt"
	"html"
	"log/slog"
	"math/big"
	"net/netip"
	"regexp"
	"strings"
	"time"
	"uuid"

	"github.com/riverqueue/river"

	"axiom/internal/platform/mail"
	"axiom/internal/platform/pg"
)

var (
	// ErrInvalidEmailCode is a registration whose email code is not the one mailed; it counts one of the code's
	// failures.
	ErrInvalidEmailCode = errors.New("accounts: wrong email code")
	// ErrEmailCodeExpired is a registration whose address has no code to check: none was sent, or it expired, was
	// replaced or failed too often. Another must be sent.
	ErrEmailCodeExpired = errors.New("accounts: email code expired or spent; send another")
	// ErrEmailVerificationOff is a request for an email code on a site that registers without one.
	ErrEmailVerificationOff = errors.New("accounts: the site does not verify addresses at registration")
	// ErrEmailVerificationNeedsMail is turning the email code on at a node that sends no mail.
	ErrEmailVerificationNeedsMail = errors.New("accounts: email verification needs mail configured on this node")
)

// The mailed code's rules (docs/domains/accounts.md「登录与会话」): six digits, ten minutes, a new one a minute after the
// last, which replaces it, and five wrong tries before it is spent.
const (
	emailCodeLifetime    = 10 * time.Minute
	emailCodeCooldown    = time.Minute
	emailCodeMaxFailures = 5
)

// emailCodeShape is the code as the mail writes it.
var emailCodeShape = regexp.MustCompile(`^[0-9]{6}$`)

// Registration sends the codes that prove an address and removes the expired ones. It is shared by the HTTP flow and
// the cleanup worker, like PasswordRecovery for resets.
type Registration struct {
	db     *pg.DB
	mailer *mail.Mailer
	scope  pg.Scope
	logger *slog.Logger
}

// RegisterRegistration registers the cleanup before the queue starts. A node without SMTP sends no code, but it still
// removes expired ones, so a node that once sent mail leaves no rows behind after SMTP is turned off.
func RegisterRegistration(db *pg.DB, queue *pg.Queue, mailer *mail.Mailer, scope pg.Scope, logger *slog.Logger) (*Registration, error) {
	r := &Registration{db: db, mailer: mailer, scope: scope, logger: logger}
	if err := river.AddWorkerSafely(queue.Workers(), river.WorkFunc(r.cleanup)); err != nil {
		return nil, err
	}
	queue.Every(time.Minute, func() river.JobArgs { return registrationCleanupArgs{} })
	return r, nil
}

// SendCodeRequest asks for the code that proves an address before registering at a console domain.
type SendCodeRequest struct {
	Host, Email, HumanCheck string
	// Language is the mail's, zh or en; empty is en.
	Language string
	ClientIP netip.Addr
}

// SendRegistrationCode mails a new code for the address, which replaces the one before; a minute after the last is the
// soonest, and sooner is a *TooManyAttempts saying how long is left. It never reads the users: the answer and its time
// are the same whether or not the address is registered. In every mode it starts the registration, so it spends the
// IP's attempt, the human check and the email domain's attempt: each mail is one more for someone's inbox.
func (s *Service) SendRegistrationCode(ctx context.Context, r SendCodeRequest) error {
	d, snap, err := s.domain(r.Host)
	if err != nil {
		return err
	}
	if d.surface != Console {
		return ErrUnknownHost
	}
	if err := s.fromIP(ctx, d.site, r.ClientIP); err != nil {
		return err
	}
	_, verify, err := s.registrationOpen(ctx, r.Host, d)
	if err != nil {
		return err
	}
	if !verify {
		return ErrEmailVerificationOff
	}
	if err := s.registrationReady(); err != nil {
		return err
	}
	site := snap.sites[d.site]
	email := normalEmail(r.Email)
	if !emailAllowed(email) {
		return ErrBadEmail
	}
	if !domainPermitted(site, domainOf(email)) {
		return ErrEmailDomainNotAllowed
	}
	if err := s.registrationStarted(ctx, site, email, r.HumanCheck); err != nil {
		return err
	}
	return s.storeEmailCode(ctx, site, email, r.Language)
}

// storeEmailCode writes the address's new code and queues its mail in one transaction, or reports the cooldown.
func (s *Service) storeEmailCode(ctx context.Context, site Site, email, language string) error {
	code := newEmailCode()
	params := StoreEmailCodeParams{
		SiteID: uuid.UUID(site.ID), EmailHash: emailHash(email),
		LifetimeSeconds: int32(emailCodeLifetime / time.Second), CooldownSeconds: int32(emailCodeCooldown / time.Second),
	}
	params.CodeHash = s.emailCodeHash(site.ID, params.EmailHash, code)
	var wait int32
	err := s.db.Tx(ctx, pg.SiteScope(params.SiteID), func(tx pg.Tx) error {
		stored, err := s.queries.StoreEmailCode(ctx, tx, params)
		if err != nil {
			return err
		}
		if len(stored) == 0 {
			wait, err = s.queries.EmailCodeWait(ctx, tx, EmailCodeWaitParams{
				SiteID: params.SiteID, EmailHash: params.EmailHash, CooldownSeconds: params.CooldownSeconds,
			})
			return err
		}
		return s.registration.mailer.Enqueue(ctx, tx, mail.Tenant{Site: params.SiteID}, codeMail(email, site.Name, language, code))
	})
	if err != nil {
		return fmt.Errorf("send a registration code: %w", err)
	}
	if wait > 0 {
		return &TooManyAttempts{RetryAfter: time.Duration(wait) * time.Second}
	}
	return nil
}

// checkEmailCode compares a typed code with the address's, in a transaction of its own so a wrong one counts even
// though the registration fails: the fifth wrong one spends the code, and that answer says so. It returns the matching
// hash for the registration's transaction to spend. A code not six digits is wrong without counting: it cannot be the
// one mailed, so it guesses nothing.
func (s *Service) checkEmailCode(ctx context.Context, site SiteID, email []byte, code string) ([]byte, error) {
	if !emailCodeShape.MatchString(code) {
		return nil, ErrInvalidEmailCode
	}
	hash := s.emailCodeHash(site, email, code)
	var refusal error
	err := s.db.Tx(ctx, pg.SiteScope(uuid.UUID(site)), func(tx pg.Tx) error {
		key := LockEmailCodeParams{SiteID: uuid.UUID(site), EmailHash: email}
		rows, err := s.queries.LockEmailCode(ctx, tx, key)
		if err != nil {
			return err
		}
		if len(rows) == 0 || !rows[0].Unexpired || rows[0].Failures >= emailCodeMaxFailures {
			refusal = ErrEmailCodeExpired
			return nil
		}
		if hmac.Equal(rows[0].CodeHash, hash) {
			return nil
		}
		failures, err := s.queries.CountEmailCodeFailure(ctx, tx, CountEmailCodeFailureParams(key))
		refusal = ErrInvalidEmailCode
		if failures >= emailCodeMaxFailures {
			refusal = ErrEmailCodeExpired
		}
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("check the email code: %w", err)
	}
	return hash, refusal
}

// emailCodeHash is a code as the table keeps it: keyed, since a plain hash of six digits is reversed by trying a
// million, and bound to the site and the address, so the same digits for another address are another hash. The key is
// the newest of the API keys' hash keys; a rotation drops the codes outstanding, which last ten minutes.
func (s *Service) emailCodeHash(site SiteID, email []byte, code string) []byte {
	sum := s.hashes.Sum(s.versions[0], fmt.Appendf(nil, "axiom-registration-code-v1\n%s\n%x\n%s", site.TypeID(), email, code))
	return sum[:]
}

// newEmailCode is six digits, each value equally likely.
func newEmailCode() string {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		panic(err) // crypto/rand never fails
	}
	return fmt.Sprintf("%06d", n.Int64())
}

// registrationReady refuses a code when this node cannot send it.
func (s *Service) registrationReady() error {
	if s.registration == nil || !s.registration.mailer.Configured() {
		return ErrMailDisabled
	}
	return nil
}

// codeMail is the code and nothing to click, with the brand kept escaped in HTML and out of headers as control
// characters.
func codeMail(to, brand, language, code string) mail.Message {
	brand = strings.Map(func(r rune) rune {
		if r < ' ' || r == 127 {
			return -1
		}
		return r
	}, brand)
	subject, text := brand+" — your registration code", "Enter this code on the registration page. It expires in 10 minutes. If you did not ask for it, ignore this email."
	if language == "zh" {
		subject, text = brand+" — 注册验证码", "请在注册页面输入以下验证码，10 分钟内有效。如果不是您本人操作，请忽略此邮件。"
	}
	return mail.Message{
		To: to, Subject: subject,
		Text: brand + "\n\n" + text + "\n\n" + code,
		HTML: "<h1>" + html.EscapeString(brand) + "</h1><p>" + html.EscapeString(text) + "</p><p><strong>" + code + "</strong></p>",
	}
}

// cleanup removes expired codes, in batches so one tick cannot hold the table for long.
func (r *Registration) cleanup(ctx context.Context, _ *river.Job[registrationCleanupArgs]) error {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := r.db.Tx(ctx, r.scope, func(tx pg.Tx) error {
		return New().PurgeEmailCodes(ctx, tx)
	}); err != nil {
		r.logger.ErrorContext(ctx, "accounts.registration_cleanup.failed", "err", err)
		return err
	}
	return nil
}

type registrationCleanupArgs struct{}

func (registrationCleanupArgs) Kind() string { return "accounts.registration_cleanup" }
func (registrationCleanupArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: pg.QueueArchive, MaxAttempts: 5}
}
