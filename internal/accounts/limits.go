package accounts

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"runtime"
	"sync"
	"time"
	"uuid"

	"golang.org/x/sync/semaphore"
)

var (
	// ErrTooManyAttempts is an attempt over one of the site's limits before sign-in: from the IP, failed sign-ins of
	// the email, or failed codes of the user. It is lifted by waiting; no account is locked.
	ErrTooManyAttempts = errors.New("accounts: too many attempts, wait and try again")
	// ErrBusy is a password hash that waited longer than the node allows for a turn to compute it.
	ErrBusy = errors.New("accounts: busy, try again shortly")
	// ErrMailDisabled is a flow that must send mail on a node that has no SMTP settings: a reset or verification link,
	// or the notice a password or email change sends, which must arrive (docs/security.md「账户安全」), so the change is
	// refused rather than made without it. Waiting does not help, unlike the ErrBusy it wraps for older error tables.
	ErrMailDisabled = fmt.Errorf("%w: this site sends no email", ErrBusy)
)

// TooManyAttempts is ErrTooManyAttempts with how long until the attempt would be let through.
type TooManyAttempts struct{ RetryAfter time.Duration }

func (*TooManyAttempts) Error() string { return ErrTooManyAttempts.Error() }

// Is makes errors.Is(err, ErrTooManyAttempts) true for it.
func (*TooManyAttempts) Is(target error) bool { return target == ErrTooManyAttempts }

// limits are a site's attempt limits before sign-in (README.md「登录前的资源」), its settings over defaultLimits.
type limits struct {
	ipBurst, ipPerMinute int // sign-ins, registrations and two-step verifications from one IP
	emailFailures        int // failed sign-ins of one email per emailWindow
	codeFailures         int // failed TOTP and recovery codes of one user per codeWindow
	challengeAttempts    int // codes per pending session
	domainBurst          int // open registrations from one email domain
	domainPerHour        int
}

var defaultLimits = limits{
	ipBurst: 20, ipPerMinute: 10, emailFailures: 10, codeFailures: 10, challengeAttempts: 5,
	domainBurst: 5, domainPerHour: 30,
}

const (
	// Registration's human check is on by default at 18 leading zero bits, which a page solves in well under a
	// second; a site can turn it off or move it within 12 to 24 bits.
	defaultHumanCheck     = true
	defaultHumanCheckBits = 18
	// Registration's mailed email code is off by default: a site turns it on once its node sends mail.
	defaultEmailVerification = false
	emailWindow              = 15 * time.Minute
	codeWindow               = time.Hour
	// defaultHashWait is how long a password hash waits for a turn before ErrBusy.
	defaultHashWait = 2 * time.Second
)

// buckets are token buckets by key, each holding size tokens and refilling one every per. A bucket is kept as the
// time it is full again (GCRA), so one that has filled up is the same as none: the entry expires then, and the LRU
// bounds how many are kept. Shared-store fallback divides the limits between nodes before using these buckets.
type buckets[K comparable] struct {
	mu   sync.Mutex // the LRU's get and put are one step here
	full *lru[K, time.Time]
}

func newBuckets[K comparable]() *buckets[K] {
	return &buckets[K]{full: newLRU[K, time.Time](cacheLimit)}
}

// take spends one of key's tokens and returns 0, or spends none and returns how long until one is left.
func (b *buckets[K]) take(key K, size int, per time.Duration, now time.Time) time.Duration {
	b.mu.Lock()
	defer b.mu.Unlock()
	full, ok := b.full.get(key, now)
	if !ok {
		full = now
	}
	if wait := full.Sub(now) + per - time.Duration(size)*per; wait > 0 {
		return wait
	}
	b.full.put(key, full.Add(per), full.Add(per))
	return 0
}

// give returns a token take spent, for an attempt that succeeded: only failures count.
func (b *buckets[K]) give(key K, per time.Duration, now time.Time) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if full, ok := b.full.get(key, now); ok {
		b.full.put(key, full.Add(-per), full.Add(-per))
	}
}

// guards are a node's counters before sign-in and its turns at password hashing.
type guards struct {
	ips    *buckets[siteIP]
	emails *buckets[siteEmail]
	resets *buckets[siteEmail]
	users  *buckets[siteUser]
	// domains holds open registrations per email domain, shared by the nodes like the other buckets.
	domains *buckets[siteEmail]
	// feedback holds each network's feedback from the models pages.
	feedback *buckets[feedbackHour]
	// coarse bounds how many login keys one source makes in the shared store, at the site's own rate and per node, so
	// that a flood cannot fill the store with them (internal/platform/kv/README.md「内存」).
	coarse *buckets[siteIP]

	hashing  *semaphore.Weighted
	hashWait time.Duration
}

type siteIP struct {
	site SiteID
	ip   netip.Addr // normalized
}

type siteEmail struct {
	site  SiteID
	email string // normalized
}

type siteUser struct {
	site SiteID
	user uuid.UUID
}

func newGuards(concurrency int, wait time.Duration) guards {
	if concurrency == 0 {
		concurrency = runtime.GOMAXPROCS(0)
	}
	if wait == 0 {
		wait = defaultHashWait
	}
	return guards{
		resets: newBuckets[siteEmail](), ips: newBuckets[siteIP](), emails: newBuckets[siteEmail](), users: newBuckets[siteUser](),
		domains: newBuckets[siteEmail](), feedback: newBuckets[feedbackHour](),
		coarse:  newBuckets[siteIP](),
		hashing: semaphore.NewWeighted(int64(concurrency)), hashWait: wait,
	}
}

// hash runs an argon2id computation in one of the node's turns, waiting at most hashWait for one; ctx ending while
// it waits returns ctx's error.
func (s *Service) hash(ctx context.Context, compute func()) error {
	wait, cancel := context.WithTimeout(ctx, s.guards.hashWait)
	defer cancel()
	if err := s.guards.hashing.Acquire(wait, 1); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return ErrBusy
	}
	defer s.guards.hashing.Release(1)
	compute()
	return nil
}
