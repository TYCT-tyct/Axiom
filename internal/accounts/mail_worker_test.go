package accounts_test

import (
	"context"
	"errors"
	"log/slog"
	"net/mail"
	"testing"
	"time"

	"github.com/riverqueue/river/rivertype"

	"axiom/internal/accounts"
	axmail "axiom/internal/platform/mail"
)

// registrationFor makes a mailer and the registration cleanup on a queue started with the notifications queue paused:
// the mail jobs stay queued, and the test runs the cleanup itself.
func registrationFor(t *testing.T, x site) *accounts.Registration {
	t.Helper()
	registration, _ := registrationOn(t, x, smtpConfig)
	return registration
}

// smtpConfig is a configuration the tests' mailers send with; nothing connects to it, the mail job is replaced.
var smtpConfig = axmail.Config{Host: "localhost", Port: 1, From: mail.Address{Address: "no-reply@example.com"}}

// registrationOn is registrationFor on a mailer started with cfg, which it also returns.
func registrationOn(t *testing.T, x site, cfg axmail.Config) (*accounts.Registration, *axmail.Mailer) {
	t.Helper()
	logger := slog.New(slog.DiscardHandler)
	queue := x.db.NewQueue(logger, platform, nil)
	mailer, err := axmail.Register(t.Context(), x.db, queue, cfg, nil, nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	registration, err := accounts.RegisterRegistration(x.db, queue, mailer, hashKeys(t, 1), platform, logger)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := exec(t, x.db, platform, "INSERT INTO river.river_queue (name, paused_at) VALUES ('notifications', now()) ON CONFLICT (name) DO UPDATE SET paused_at = now()"); err != nil {
		t.Fatal(err)
	}
	if err := queue.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(t.Context()), 10*time.Second)
		defer cancel()
		if err := queue.Stop(ctx); err != nil {
			t.Error(err)
		}
	})
	return registration, mailer
}

// TestRegistrationMailWorksOnceSMTPIsSaved: a node started without SMTP takes the registration-code job as soon as the
// mailer is given a configuration, without a restart: the queue refuses to insert a job whose worker the node lacks, so
// the worker must have been registered at startup.
func TestRegistrationMailWorksOnceSMTPIsSaved(t *testing.T) {
	t.Parallel()
	x := newTestSite(t)
	registration, mailer := registrationOn(t, x, axmail.Config{})
	sent := &mailbox{}
	registration.DeliverTo(sent.deliver)
	x.s.UseRegistration(registration)
	x.rules(t, "open", true)
	w := registrationWorld{x, registration, sent}
	const email = "later@example.com"
	if err := x.sendCode(t, email); !errors.Is(err, accounts.ErrMailDisabled) {
		t.Fatalf("before SMTP is saved: %v", err)
	}

	mailer.Use(smtpConfig)
	if err := x.sendCode(t, email); err != nil {
		t.Fatalf("after SMTP is saved: %v", err)
	}
	if code := w.code(t, email); len(code) != 6 {
		t.Errorf("the mail carried %q", code)
	}
}

// TestRegistrationMailWaitsOnANodeWithoutASender: a job a node takes when its mailer has no sender (another node saved
// SMTP, or turned it off, and this one has not reloaded) waits for a sender instead of cancelling, and keeps the address
// the retry needs.
func TestRegistrationMailWaitsOnANodeWithoutASender(t *testing.T) {
	t.Parallel()
	x := registrationSite(t)
	x.rules(t, "open", true)
	const email = "wait@example.com"
	if err := x.sendCode(t, email); err != nil {
		t.Fatal(err)
	}
	x.sent.refuse = axmail.ErrNotConfigured
	err := x.registration.WorkCodes(t.Context())
	if !isSnooze(err) {
		t.Fatalf("a job without a sender answered %v, want a snooze", err)
	}
	if n := count(t, x.db, "SELECT count(*) FROM accounts.registration_email_codes WHERE email IS NOT NULL"); n != 1 {
		t.Fatalf("the address was cleared: %d requests still name one, want 1", n)
	}
	x.sent.refuse = nil
	if err := x.registration.WorkCodes(t.Context()); err != nil {
		t.Fatalf("the retry once a sender exists: %v", err)
	}
	x.receivedCode(t, email)
}

// TestPasswordResetMailWorksOnceSMTPIsSaved is TestRegistrationMailWorksOnceSMTPIsSaved for password recovery.
func TestPasswordResetMailWorksOnceSMTPIsSaved(t *testing.T) {
	t.Parallel()
	x := recoverySiteOn(t, axmail.Config{})
	if err := x.s.RequestPasswordReset(t.Context(), requestFor(x.email)); !errors.Is(err, accounts.ErrMailDisabled) {
		t.Fatalf("before SMTP is saved: %v", err)
	}

	x.mailer.Use(smtpConfig)
	id := x.requestReset(t, x.email, "en")
	if err := x.recovery.ProcessPasswordReset(t.Context(), id); err != nil {
		t.Fatal(err)
	}
	if got := texts(t, x.db, platform, "SELECT count(*)::text FROM platform.mail_outbox"); got[0] != "1" {
		t.Errorf("mail queued after the request = %s, want 1", got[0])
	}
}

// TestPasswordResetWaitsOnANodeWithoutASender: the job neither fails nor spends an attempt on a node whose mailer has
// no sender, and the request survives for the node that has one.
func TestPasswordResetWaitsOnANodeWithoutASender(t *testing.T) {
	t.Parallel()
	x := recoverySite(t)
	id := x.requestReset(t, x.email, "en")
	x.mailer.Use(axmail.Config{})
	if err := x.recovery.WorkPasswordReset(t.Context(), id); !isSnooze(err) {
		t.Fatalf("a job without a sender answered %v, want a snooze", err)
	}
	if got := texts(t, x.db, platform, "SELECT count(*)::text FROM accounts.password_reset_requests WHERE email IS NOT NULL"); got[0] != "1" {
		t.Fatalf("the request was dropped: %s left, want 1", got[0])
	}
	x.mailer.Use(smtpConfig)
	if err := x.recovery.WorkPasswordReset(t.Context(), id); err != nil {
		t.Fatalf("the retry once a sender exists: %v", err)
	}
	if got := texts(t, x.db, platform, "SELECT count(*)::text FROM platform.mail_outbox"); got[0] != "1" {
		t.Errorf("mail queued = %s, want 1", got[0])
	}
}

func requestFor(email string) accounts.PasswordResetRequest {
	return accounts.PasswordResetRequest{Host: console, Email: email, ClientIP: client}
}

func isSnooze(err error) bool {
	snooze, _ := errors.AsType[*rivertype.JobSnoozeError](err)
	return snooze != nil
}
