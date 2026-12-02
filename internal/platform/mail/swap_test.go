package mail

import (
	"context"
	"errors"
	"log/slog"
	"net"
	netmail "net/mail"
	"strings"
	"sync"
	"testing"
	"uuid"

	"axiom/internal/platform/audit"
	"axiom/internal/platform/egress"
	"axiom/internal/platform/egresstest"
	"axiom/internal/platform/pg"
)

// serverConfig is a configuration for the fake server of the port. The tests tell servers apart by port because the
// fake's certificate names 127.0.0.1, the host every one of them must keep.
func serverConfig(port int) Config {
	return Config{Host: "127.0.0.1", Port: port, From: netmail.Address{Name: "Axiom", Address: "no-reply@axiom.example"}}
}

// routedTo points each sender at the fake server its configured host names, and lets a test hold the dial of one host
// until it says so: the held dial is the moment a send is in flight.
func routedTo(t *testing.T, servers map[int]*fakeServer, held int, started chan<- struct{}, release <-chan struct{}) func(*sender) {
	t.Helper()
	exit := egress.NewForTesting(egresstest.Loopback(t))
	var once sync.Once
	return func(s *sender) {
		server := servers[s.cfg.Port]
		s.addr, s.roots, s.exit = server.ln.Addr().String(), server.pool, exit
		if s.cfg.Port != held {
			return
		}
		dial := s.dial
		s.dial = func(ctx context.Context) (net.Conn, error) {
			once.Do(func() { close(started) })
			<-release
			return dial(ctx)
		}
	}
}

func newBareMailer(t *testing.T, w *queueWorld) *Mailer {
	t.Helper()
	mailer, err := Register(t.Context(), w.db, w.queue, Config{}, nil, nil, slog.New(slog.NewTextHandler(w.logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	return mailer
}

// TestUseAppliesToTheNextSend: a node that starts without SMTP refuses to enqueue; once it is given a configuration it
// sends through that server, a changed one takes the next message to the other server, and the zero one switches email
// off again, all without a restart.
func TestUseAppliesToTheNextSend(t *testing.T) {
	t.Parallel()
	w := newQueueWorld(t)
	a, b := startTLSServer(t, nil), startTLSServer(t, nil)
	started, release := make(chan struct{}), make(chan struct{})
	close(release)
	mailer := newBareMailer(t, w)
	mailer.setTune(routedTo(t, map[int]*fakeServer{1: a, 2: b}, 0, started, release))
	w.start(t)
	tenant := Tenant{Site: uuid.NewV7()}
	if err := w.db.Tx(t.Context(), pg.NewScope(false, []uuid.UUID{tenant.Site}, nil), func(tx pg.Tx) error {
		return mailer.Enqueue(t.Context(), tx, tenant, welcome)
	}); !errors.Is(err, ErrNotConfigured) || mailer.Configured() {
		t.Fatalf("a node with no SMTP: Enqueue = %v, Configured = %t", err, mailer.Configured())
	}

	mailer.Use(serverConfig(1))
	w.enqueue(t, mailer, tenant, welcome)
	if got := waitDelivery(t, a); !strings.Contains(string(got.payload), "To: <user@example.com>") {
		t.Errorf("the first server received %q", got.payload)
	}

	mailer.Use(serverConfig(2))
	second := welcome
	second.To = "other@example.com"
	w.enqueue(t, mailer, tenant, second)
	if got := waitDelivery(t, b); !strings.Contains(string(got.payload), "To: <other@example.com>") {
		t.Errorf("the second server received %q", got.payload)
	}
	if n := len(a.messages); n != 0 {
		t.Errorf("the replaced server received %d more messages", n)
	}

	mailer.Use(Config{})
	if mailer.Configured() {
		t.Error("the zero configuration left email on")
	}
}

// TestASwapDuringASendLeavesThatSendAlone: a message being sent when the configuration is replaced finishes on the
// server it started on; the next one goes to the new server. The dial is held with channels, so the swap lands inside
// the send without waiting on a clock.
func TestASwapDuringASendLeavesThatSendAlone(t *testing.T) {
	t.Parallel()
	w := newQueueWorld(t)
	a, b := startTLSServer(t, nil), startTLSServer(t, nil)
	started, release := make(chan struct{}), make(chan struct{})
	mailer := newBareMailer(t, w)
	mailer.setTune(routedTo(t, map[int]*fakeServer{1: a, 2: b}, 1, started, release))
	mailer.Use(serverConfig(1))
	w.start(t)
	tenant := Tenant{Site: uuid.NewV7()}
	w.enqueue(t, mailer, tenant, welcome)

	<-started // the worker holds the first sender and is about to dial
	mailer.Use(serverConfig(2))
	if got := mailer.current.Load().cfg.Port; got != 2 {
		t.Fatalf("the sender in force is for port %d, want 2", got)
	}
	close(release)
	if got := waitDelivery(t, a); !strings.Contains(string(got.payload), "To: <user@example.com>") {
		t.Errorf("the send in flight reached %q on the first server", got.payload)
	}
	if attempt := w.waitForJob(t, "completed"); attempt != 1 {
		t.Errorf("the send in flight took %d attempts, want 1", attempt)
	}

	second := welcome
	second.To = "other@example.com"
	w.enqueue(t, mailer, tenant, second)
	if got := waitDelivery(t, b); !strings.Contains(string(got.payload), "To: <other@example.com>") {
		t.Errorf("the next send reached %q on the second server", got.payload)
	}
	if n := len(a.messages); n != 0 {
		t.Errorf("the replaced server received %d more messages", n)
	}
}

// TestAnotherNodePicksUpASavedConfiguration: a node that saved nothing reads what was saved on another, through the same
// load Follow runs every interval: nothing stored leaves the environment in force, a stored configuration replaces it,
// an unchanged one keeps the sender it has, and a stored "disabled" beats the environment.
func TestAnotherNodePicksUpASavedConfiguration(t *testing.T) {
	t.Parallel()
	w := newQueueWorld(t)
	keys := settingsKeys(t)
	env := serverConfig(25)
	node := newBareMailer(t, w)
	load := func(ctx context.Context) (Config, error) { return Load(ctx, w.db, pg.PlatformScope(), keys, env) }
	reload := func() *sender {
		t.Helper()
		if err := node.reload(t.Context(), load); err != nil {
			t.Fatal(err)
		}
		return node.current.Load()
	}
	save := func(s Settings) {
		t.Helper()
		if err := w.db.Tx(t.Context(), pg.PlatformScope(), func(tx pg.Tx) error {
			_, err := SaveConfig(t.Context(), tx, keys, audit.System("mail.test"), s, "")
			return err
		}); err != nil {
			t.Fatal(err)
		}
	}

	if s := reload(); s == nil || s.cfg.Port != 25 {
		t.Fatalf("nothing stored: the sender is %+v, want the environment's", s)
	}
	save(Settings{Enabled: true, Host: "smtp.example.com", Port: 465, Username: "u", From: "no-reply@example.com", Password: new("p")})
	saved := reload()
	if saved == nil || saved.cfg.Host != "smtp.example.com" || saved.cfg.Port != 465 || saved.cfg.Password.Reveal() != "p" {
		t.Fatalf("after the save: the sender is %+v", saved)
	}
	if again := reload(); again != saved {
		t.Error("an unchanged configuration rebuilt the sender")
	}
	save(Settings{})
	if s := reload(); s != nil || node.Configured() {
		t.Errorf("a saved \"disabled\" left the sender %+v in force over the environment", s)
	}
}

// TestAReloadReadBeforeASaveDoesNotReplaceIt: the reload read the stored configuration, the administrator saved a newer
// one on this node, and only then did the reload finish; it must leave the saved one in force. The read is held with
// channels, so the save lands between the read and its use without waiting on a clock.
func TestAReloadReadBeforeASaveDoesNotReplaceIt(t *testing.T) {
	t.Parallel()
	node := &Mailer{logger: slog.New(slog.DiscardHandler), throttle: newThrottle()}
	read, release := make(chan struct{}), make(chan struct{})
	load := func(ctx context.Context) (Config, error) {
		close(read)
		<-release
		return serverConfig(1), ctx.Err() // what was stored before the save
	}
	done := make(chan error)
	go func() { done <- node.reload(t.Context(), load) }()

	<-read
	node.Use(serverConfig(2)) // the save, committed after the read began
	close(release)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if s := node.current.Load(); s == nil || s.cfg.Port != 2 {
		t.Fatalf("the sender in force is %+v, want the saved one on port 2", s)
	}

	// A reload that started after the save applies what it reads.
	if err := node.reload(t.Context(), func(context.Context) (Config, error) { return serverConfig(3), nil }); err != nil {
		t.Fatal(err)
	}
	if s := node.current.Load(); s == nil || s.cfg.Port != 3 {
		t.Fatalf("a later reload left %+v, want port 3", s)
	}
}
