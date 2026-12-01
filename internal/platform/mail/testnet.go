package mail

import (
	"axiom/internal/platform/egress"
	"axiom/internal/platform/egresstest"
)

// UseTestNetwork lets the mailer reach a test SMTP server outside this package, such as a container on loopback: the
// policy allows the loopback dial and trusts the server's certificate. Only a test binary can mint the policy, so a
// deployment cannot loosen its sender through this. Call it on a configured mailer before the queue starts.
func (m *Mailer) UseTestNetwork(p egresstest.Policy) {
	m.setTune(func(s *sender) {
		s.exit = egress.NewForTesting(p)
		s.roots = p.RootCAs()
	})
}

// setTune adjusts the sender in force and every one made after it.
func (m *Mailer) setTune(tune func(*sender)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.tune = tune
	if s := m.current.Load(); s != nil {
		tune(s)
	}
}
