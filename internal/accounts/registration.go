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
	"slices"
	"strings"
	"time"
	"uuid"

	"github.com/riverqueue/river"

	"axiom/internal/platform/mail"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/secret"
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
	// errLastEmailCodeGuess is the fifth wrong code, which spends the code: answered as ErrEmailCodeExpired, since
	// another must be sent, and recorded as a failed guess like the four before it.
	errLastEmailCodeGuess = fmt.Errorf("%w: the fifth wrong code", ErrEmailCodeExpired)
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

// Registration mails the codes that prove an address and removes the expired ones. It is shared by the HTTP flow, the
// mail job and the cleanup, like PasswordRecovery for resets.
type Registration struct {
	db     *pg.DB
	queue  *pg.Queue
	mailer *mail.Mailer
	hashes *secret.MACKeys
	scope  pg.Scope
	logger *slog.Logger
	// deliver sends a code's mail; the mailer's Send, which keeps no copy. draw is the code's source. Tests replace
	// both (export_test.go): they read a code where it is sent, never from the database.
	deliver func(context.Context, mail.Message) error
	draw    func() string
}

// RegisterRegistration registers the mail job and the cleanup before the queue starts, on every node whether or not
// SMTP is configured (see RegisterPasswordRecovery). hashes keys the codes, as it keys the API keys.
func RegisterRegistration(db *pg.DB, queue *pg.Queue, mailer *mail.Mailer, hashes *secret.MACKeys, scope pg.Scope, logger *slog.Logger) (*Registration, error) {
	r := &Registration{db: db, queue: queue, mailer: mailer, hashes: hashes, scope: scope, logger: logger, deliver: mailer.Send, draw: newEmailCode}
	tick := func() river.JobArgs { return registrationCleanupArgs{} }
	if err := registerMailWorkers(queue, tick, r.cleanup, r.work); err != nil {
		return nil, err
	}
	return r, nil
}

// DeliverTo sends the codes' mail through send instead of the mailer, for a test that reads a code where it is sent:
// it is in no table and no outbox. Call it before the queue starts.
func (r *Registration) DeliverTo(send func(context.Context, mail.Message) error) { r.deliver = send }

// SendCodeRequest asks for the code that proves an address before registering at a console domain.
type SendCodeRequest struct {
	Host, Email, HumanCheck string
	// Language is the mail's, zh or en; empty is en.
	Language string
	ClientIP netip.Addr
}

// SendRegistrationCode asks for a new code for the address, which replaces the one before at once; a minute after the
// last request is the soonest, and sooner is a *TooManyAttempts saying how long is left. The request stores the address
// and queues the mail job by the request's ID; the job draws the code, so it is never written anywhere. It never reads
// the users: the answer and its time are the same whether or not the address is registered. In every mode it starts the
// registration, so it spends the IP's attempt, the human check and the email domain's attempt: each mail is one more for
// someone's inbox.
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
	return s.requestEmailCode(ctx, site.ID, email, passwordLanguage(r.Language))
}

// requestEmailCode stores the address's request and queues its mail job in one transaction, or reports the cooldown.
func (s *Service) requestEmailCode(ctx context.Context, site SiteID, email, language string) error {
	params := StoreEmailCodeRequestParams{
		SiteID: uuid.UUID(site), EmailHash: emailHash(email), ID: uuid.NewV7(), Email: &email, Language: language,
		LifetimeSeconds: int32(emailCodeLifetime / time.Second), CooldownSeconds: int32(emailCodeCooldown / time.Second),
	}
	var wait int32
	err := s.db.Tx(ctx, pg.SiteScope(params.SiteID), func(tx pg.Tx) error {
		stored, err := s.queries.StoreEmailCodeRequest(ctx, tx, params)
		if err != nil {
			return err
		}
		if len(stored) == 0 {
			wait, err = s.queries.EmailCodeWait(ctx, tx, EmailCodeWaitParams{
				SiteID: params.SiteID, EmailHash: params.EmailHash, CooldownSeconds: params.CooldownSeconds,
			})
			return err
		}
		_, err = s.registration.queue.InsertManyTx(ctx, tx, []river.InsertManyParams{{Args: emailCodeArgs{Site: params.SiteID, ID: params.ID}}})
		return err
	})
	if err != nil {
		return fmt.Errorf("send a registration code: %w", err)
	}
	if wait > 0 {
		return &TooManyAttempts{RetryAfter: time.Duration(wait) * time.Second}
	}
	return nil
}

// emailCodeArgs is what the queue carries: the site, which is no secret, and the request's ID, never the address.
type emailCodeArgs struct {
	Site uuid.UUID `json:"site"`
	ID   uuid.UUID `json:"id"`
}

func (emailCodeArgs) Kind() string { return "accounts.registration_code" }
func (emailCodeArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: pg.QueueNotifications, MaxAttempts: 5}
}

var errEmailCodeJob = errors.New("accounts: registration code mail failed")

// work mails one request's code. A recipient mailed too recently waits, and so does a node with no sender; a message
// refused for good forgets the address and stops; anything else is tried again, at most five times.
func (r *Registration) work(ctx context.Context, job *river.Job[emailCodeArgs]) error {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	err := r.process(ctx, job.Args)
	switch {
	case err == nil:
		return nil
	case errors.Is(err, mail.ErrRateLimited):
		return river.JobSnooze(time.Minute)
	case errors.Is(err, mail.ErrNotConfigured):
		// This node has no sender now; another node, or this one once it reloads, sends it. The address stays.
		return river.JobSnooze(noSenderWait)
	case errors.Is(err, mail.ErrRejected) || errors.Is(err, mail.ErrInvalidMessage):
		r.logFailure(ctx, job, err)
		if err := r.db.Tx(ctx, pg.SiteScope(job.Args.Site), func(tx pg.Tx) error {
			return New().ForgetEmailCodeRequest(ctx, tx, job.Args.ID)
		}); err != nil {
			r.logFailure(ctx, job, err)
		}
		return river.JobCancel(errEmailCodeJob)
	default:
		r.logFailure(ctx, job, err)
		return errEmailCodeJob
	}
}

// process mails one request's code in three steps. Under the request's lock it draws a code and commits its hash, so
// the code is valid before any mail carries it; then it sends the mail outside the transaction; then it clears the
// address. A send that fails, or a node that stops before the address is cleared, leaves the address for the job's
// retry, which draws another code and replaces the hash: every code a user receives was valid when it was sent, and a
// later one may replace it, as a resend does. A request replaced, served or expired since sends nothing. A code is
// never the one it replaces or an earlier attempt's, so a replaced mail stops working.
func (r *Registration) process(ctx context.Context, a emailCodeArgs) error {
	var msg *mail.Message
	var hash []byte
	err := r.db.Tx(ctx, pg.SiteScope(a.Site), func(tx pg.Tx) error {
		q := New()
		rows, err := q.LockEmailCodeRequest(ctx, tx, a.ID)
		if err != nil || len(rows) == 0 || rows[0].Email == nil {
			return err
		}
		request := rows[0]
		if !request.Pending {
			return q.ForgetEmailCodeRequest(ctx, tx, a.ID)
		}
		var code string
		code, hash = r.drawCode(SiteID(a.Site), request.EmailHash, request.PreviousCodeHash, request.CodeHash)
		msg = new(codeMail(*request.Email, request.Name, request.Language, code))
		return q.IssueEmailCode(ctx, tx, IssueEmailCodeParams{ID: a.ID, CodeHash: hash})
	})
	if err != nil || msg == nil {
		return err
	}
	if err := r.deliver(ctx, *msg); err != nil {
		return err
	}
	return r.db.Tx(ctx, pg.SiteScope(a.Site), func(tx pg.Tx) error {
		return New().EmailCodeSent(ctx, tx, EmailCodeSentParams{ID: a.ID, CodeHash: hash})
	})
}

// drawCode draws until the code differs from every one it must not repeat.
func (r *Registration) drawCode(site SiteID, email []byte, avoid ...[]byte) (string, []byte) {
	for {
		code := r.draw()
		hash := codeHash(r.hashes, site, email, code)
		if !slices.ContainsFunc(avoid, func(other []byte) bool { return hmac.Equal(hash, other) }) {
			return code, hash
		}
	}
}

// logFailure records the category and the SQLSTATE: the address and the code must not reach the log.
func (r *Registration) logFailure(ctx context.Context, job *river.Job[emailCodeArgs], err error) {
	category := "unknown"
	switch {
	case errors.Is(err, mail.ErrRejected):
		category = "rejected"
	case errors.Is(err, mail.ErrInvalidMessage):
		category = "invalid_message"
	case errors.Is(err, context.DeadlineExceeded):
		category = "timeout"
	case pg.SQLState(err) != "":
		category = "database"
	}
	r.logger.ErrorContext(ctx, "accounts.registration_code.failed", "job_id", job.ID, "attempt", job.Attempt,
		"category", category, "sqlstate", pg.SQLState(err))
}

// checkEmailCode compares a typed code with the address's, in a transaction of its own so a wrong one counts even
// though the registration fails: the fifth wrong one spends the code, and that answer says so. It returns the matching
// hash for the registration's transaction to spend. A code not six digits is wrong without counting: it cannot be the
// one mailed, so it guesses nothing.
func (s *Service) checkEmailCode(ctx context.Context, site SiteID, email []byte, code string) ([]byte, error) {
	if !emailCodeShape.MatchString(code) {
		return nil, ErrInvalidEmailCode
	}
	hash := codeHash(s.hashes, site, email, code)
	var refusal error
	err := s.db.Tx(ctx, pg.SiteScope(uuid.UUID(site)), func(tx pg.Tx) error {
		key := LockEmailCodeParams{SiteID: uuid.UUID(site), EmailHash: email}
		rows, err := s.queries.LockEmailCode(ctx, tx, key)
		if err != nil {
			return err
		}
		if len(rows) == 0 || !rows[0].Usable {
			refusal = ErrEmailCodeExpired
			return nil
		}
		if hmac.Equal(rows[0].CodeHash, hash) {
			return nil
		}
		failures, err := s.queries.CountEmailCodeFailure(ctx, tx, CountEmailCodeFailureParams(key))
		refusal = ErrInvalidEmailCode
		if failures >= emailCodeMaxFailures {
			refusal = errLastEmailCodeGuess
		}
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("check the email code: %w", err)
	}
	return hash, refusal
}

// codeHash is a code as the table keeps it: keyed, since a plain hash of six digits is reversed by trying a million,
// and bound to the site and the address, so the same digits for another address are another hash. The key is the
// newest of the API keys' hash keys; a rotation drops the codes outstanding, which last ten minutes.
func codeHash(keys *secret.MACKeys, site SiteID, email []byte, code string) []byte {
	sum := keys.Sum(keys.Versions()[0], fmt.Appendf(nil, "axiom-registration-code-v1\n%s\n%x\n%s", site.TypeID(), email, code))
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
