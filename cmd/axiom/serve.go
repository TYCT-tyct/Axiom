package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"time"

	"axiom/internal/billing"
	"axiom/internal/catalog"
	"axiom/internal/gateway"
	"axiom/internal/observability"
	"axiom/internal/payments"
	"axiom/internal/platform/alert"
	"axiom/internal/platform/egress"
	"axiom/internal/platform/iplocation"
	"axiom/internal/platform/kv"
	"axiom/internal/platform/mail"
	"axiom/internal/platform/objectstore"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/secret"
	"axiom/internal/platform/telemetry"
	"axiom/internal/platform/webui"
	"axiom/internal/suppliers"
)

// The call-record writer's sizes. Capacity is about the node's in-flight limit (internal/gateway README「并发、背压与
// 共享状态」): every admitted call reserves one record, so a full spill refuses new calls instead of dropping a record.
// Batches of 500 records or 200 ms keep the insert rate low (internal/observability README「写入」). Dir comes from
// AXIOM_CALL_LOG_DIR; cmd/axiom/settings.go defaults it to ./call-log.
var callRecords = observability.Config{
	Capacity: 5000, BatchSize: 500, FlushInterval: 200 * time.Millisecond, RetryBase: 100 * time.Millisecond,
	RetryMax:     5 * time.Second,
	WriteTimeout: 10 * time.Second,
}

// bodyTimeout bounds how long a client may take to send a request body. Generous for large uploads over slow
// links; the gateway sets size limits and per-route deadlines on top.
const bodyTimeout = 2 * time.Minute

// defaultStartupTimeout bounds how long a command waits for the database before it starts.
const defaultStartupTimeout = 30 * time.Second

// listening is one of the node's HTTP servers and the address variable it listens on.
type listening struct {
	variable, addr, key string
	server              *http.Server
	listener            net.Listener
	tls                 bool // mutual TLS with the deployment's node certificates
}

// serve runs the node until ctx ends, then shuts down: the node reports not ready, its listeners stop accepting,
// and requests in flight and the jobs of the queue get up to AXIOM_SHUTDOWN_TIMEOUT to finish. It refuses to start against a database whose
// login escapes row-level security, that lacks this program's migrations, or that does not answer within
// AXIOM_STARTUP_TIMEOUT, with key files it cannot read, or with a console contract it cannot enforce.
func serve(ctx context.Context, environ []string, logger *slog.Logger) error {
	return serveWith(ctx, environ, logger, nodeDeps{
		outbound: directEgress, record: startRecorder, prices: catalog.NewFetcher, limits: gateway.DefaultConfig(),
	})
}

// directEgress is the client a node reaches its suppliers through in production.
func directEgress(tel *telemetry.Telemetry) (*egress.Client, error) {
	return egress.New(egress.Direct, egress.WithTracerProvider(tel.Traces))
}

// awaitEnd waits until the node is asked to stop (nil), a listener stops, the billing loop ends because this node's
// holder was reaped, or another process takes the node's name (kv.Client.Lost), and says which of the last three it was.
// A database out of reach is none of them: the node serves through it and takes its name back after.
func awaitEnd(ctx context.Context, served <-chan error, reaped <-chan error, lost <-chan struct{}) error {
	select {
	case <-lost:
		return errors.New("another process took this node's name in the database while this one could not reach it: two processes must not run as one node")
	case err := <-served:
		return fmt.Errorf("a listener stopped: %w", err)
	case err := <-reaped:
		return fmt.Errorf("this node's holder is gone: %w", err)
	case <-ctx.Done():
		return nil
	}
}

// consoleParts are what the node builds from its configuration before it touches the database: the secrets read from
// protected files, whose errors name the variable and never the path or the contents, and the contract the guard
// enforces. The master key file is read once here; the database check (openCheckedDatabase) gives that one ring the
// write version the database chose, and the login and mail keys were derived from the same snapshot.
type consoleParts struct {
	cfg           nodeSettings
	gate          gateway.Config     // the in-process limits the call path and the accounts module share
	masterKeys    *secret.MasterKeys // the one master-key read; the mail worker derives the recipient key from it
	master        *secret.Keyring    // seals users' TOTP secrets and suppliers' credentials; openCheckedDatabase sets its write version
	loginKey      secret.LoginKey    // from the same master-key snapshot, under the login label
	hashes        *secret.MACKeys    // keys API keys are hashed with
	identity      []byte             // derives what replaces the client's identifiers upstream
	contract      *contract
	adminContract *contract
	// operationsContract is read even when the operations listener is off, so a contract this program cannot enforce
	// fails every start, not the first one that opens the listener.
	operationsContract *contract
	frontend           *webui.Frontend      // the pages of the three apps
	places             *iplocation.Resolver // names where a session's address is; knows no place without a database file
	alerts             alert.Sink
	paymentSignals     *payments.SignalState
	datasets           *catalog.Fetcher // the price job's reader of the public price lists, which importModels reads too; nil without it
	mailer             *mail.Mailer     // set once the queue's workers are registered; the admin's mail settings swap its sender

	sessionCursorKey [32]byte // derived from the master snapshot under its own cursor label
}

// datasetReader is the price job's reader of the public price lists, or nil on a node started without the job.
func datasetReader(prices func(*egress.Client) *catalog.Fetcher, exit *egress.Client) *catalog.Fetcher {
	if prices == nil {
		return nil
	}
	return prices(exit)
}

func loadConsole(cfg nodeSettings, limits gateway.Config) (consoleParts, error) {
	// One read of the master key file gives the ring openCheckedDatabase checks and the snapshot the login and mail keys
	// are derived from under labels of their own, so a replacement during startup cannot mix versions and neither key
	// follows the hash keys' rotation (internal/platform/kv/README.md「键」). The plaintext stays in secret.
	master, err := secret.LoadMaster(cfg.masterKeyFile)
	if err != nil {
		return consoleParts{}, err
	}
	loginKey, err := master.LoginKey()
	if err != nil {
		return consoleParts{}, err
	}
	sessionCursorKey, err := master.DeriveKey("axiom console call sessions cursor v1")
	if err != nil {
		return consoleParts{}, err
	}
	hashes, err := secret.LoadMAC(cfg.keyHashFile)
	if err != nil {
		return consoleParts{}, err
	}
	identity, err := secret.LoadSecret(identityKeyFileVar, cfg.identityKeyFile)
	if err != nil {
		return consoleParts{}, err
	}
	places, err := iplocation.Open(cfg.ipLocation)
	if err != nil {
		return consoleParts{}, err
	}
	console, err := consoleContract()
	if err != nil {
		return consoleParts{}, err
	}
	admin, err := adminContract()
	if err != nil {
		return consoleParts{}, err
	}
	operations, err := operationsContract()
	if err != nil {
		return consoleParts{}, err
	}
	frontend, err := webui.Open(cfg.webAssetsDir)
	if err != nil {
		return consoleParts{}, err
	}
	return consoleParts{
		places: places, cfg: cfg, gate: limits, masterKeys: master, master: master.Keyring(), loginKey: loginKey, sessionCursorKey: sessionCursorKey, hashes: hashes, identity: identity, contract: console, adminContract: admin, operationsContract: operations, frontend: frontend,
	}, nil
}

// registerBillingJobs adds billing's jobs, which need only the database, to the queue before it starts.
func registerBillingJobs(db *pg.DB, queue *pg.Queue, tel *telemetry.Telemetry, logger *slog.Logger) error {
	// The ledger checks itself once a day, on whichever node leads the queue (the check needs only the database, so it
	// is registered here and not with the call path, which starts after the queue).
	if err := billing.RegisterReconcile(billing.ReconcileConfig{
		DB: db, Scope: pg.PlatformScope(), Queue: queue, Logger: logger, Meter: tel.Metrics.Meter("axiom/billing"),
	}); err != nil {
		return err
	}
	// Credit past its expiry is written off every minute by whichever node leads the queue (docs/domains/billing.md「额度批次」).
	if err := billing.RegisterExpire(billing.ExpireConfig{
		DB: db, Scope: pg.PlatformScope(), Queue: queue, Logger: logger, Meter: tel.Metrics.Meter("axiom/billing"),
	}); err != nil {
		return err
	}
	// A subscription's windows pass, its term ends and what is left of its liability is written off every minute, by
	// whichever node leads the queue (docs/domains/billing.md「订阅套餐」).
	if err := billing.RegisterSubscriptions(billing.SubscriptionConfig{
		DB: db, Scope: pg.PlatformScope(), Queue: queue, Logger: logger, Meter: tel.Metrics.Meter("axiom/billing"),
	}); err != nil {
		return err
	}
	// Estimated charges are corrected from the suppliers' records by whichever node leads the queue
	// (docs/domains/billing.md「用量来源与暂估」).
	return billing.RegisterCorrections(billing.CorrectConfig{
		DB: db, Scope: pg.PlatformScope(), Queue: queue, Logger: logger, Meter: tel.Metrics.Meter("axiom/billing"),
	})
}

// closeWithin gives cleanup its own deadline after the node's context has ended.
func closeWithin(ctx context.Context, timeout time.Duration, close func(context.Context) error) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), timeout)
	defer cancel()
	return close(ctx)
}

// stopQueue stops the queue within timeout, on a context that outlives the one that ended the node.
func stopQueue(ctx context.Context, queue *pg.Queue, timeout time.Duration, logger *slog.Logger) {
	if err := closeWithin(ctx, timeout, queue.Stop); err != nil {
		logger.Error("stopping the job queue", "err", err)
	}
}

// openCheckedDatabase opens the node's database and checks that the key ring it needs is complete and agrees with the
// database, both under one AXIOM_STARTUP_TIMEOUT. The key ring check reads every envelope store, so a lock held on one of
// them is the database not answering, like a lock held on the fallback prices. master is the ring loadConsole read
// before the database, so a file the node cannot use is named as such instead of as a connection failure, and the
// login key came from the same read; CheckRing checks this ring under the lock instead of reading the file again.
func openCheckedDatabase(ctx context.Context, cfg nodeSettings, tel *telemetry.Telemetry,
	master *secret.Keyring, logger *slog.Logger,
) (*pg.DB, *secret.Keyring, error) {
	ctx, cancel := context.WithTimeoutCause(ctx, cfg.startupTimeout, errNoAnswer)
	defer cancel()
	db, err := checkedDatabase(ctx, cfg.databaseURL, pg.WithTracerProvider(tel.Traces),
		pg.WithCompletionReserve(cfg.completionReserve), pg.WithNodes(cfg.valkey.Nodes))
	if err != nil {
		return nil, nil, err
	}
	err = db.ReadTx(ctx, pg.PlatformScope(), func(tx pg.Tx) error { return billing.CheckFallbacks(ctx, tx) })
	if err != nil && errors.Is(context.Cause(ctx), errNoAnswer) {
		err = errNoAnswer
	}
	if err != nil {
		db.Close()
		return nil, nil, err
	}
	logConnectionBudget(logger, db)
	ring, status, err := keyRotation(db, cfg.masterKeyFile).CheckRing(ctx, master)
	if err == nil {
		if len(status.Unregistered) != 0 {
			logger.Warn("keyring: envelope columns from a newer release; retiring and deleting keys wait for a node that registers them",
				"columns", status.Unregistered)
		}
		return db, ring, nil
	}
	db.Close()
	if errors.Is(context.Cause(ctx), errNoAnswer) {
		return nil, nil, errNoAnswer
	}
	return nil, nil, err
}

// logConnectionBudget reports the numbers the startup check derived from the database's limits, so a deployment can
// see what it will use before the listeners serve.
func logConnectionBudget(logger *slog.Logger, db *pg.DB) {
	if budget, ok := db.Budget(); ok {
		logger.Info("database connection budget", "max_connections", budget.MaxConnections, "reserved", budget.Reserved,
			"nodes", budget.Nodes, "share", budget.Share, "pool", budget.Pool, "completion", budget.Completion)
	}
}

// startRecorder starts the call-record writer, reporting to the node's metrics. It completes a pending record from
// billing's ledger when the call's settlement committed after all.
func startRecorder(ctx context.Context, db *pg.DB, tel *telemetry.Telemetry, dir string, logger *slog.Logger) (*observability.Recorder, error) {
	cfg := callRecords
	cfg.Dir = dir
	cfg.Meter = tel.Metrics.Meter("axiom/observability")
	cfg.Ledger = gateway.LedgerAmounts(billing.NewChargeReader(logger, tel.Metrics.Meter("axiom/billing")))
	return observability.NewRecorder(ctx, db, pg.PlatformScope(), cfg, logger)
}

// closeRecorder drains the recorder within timeout, on a context that outlives the one that ended the node.
func closeRecorder(ctx context.Context, recorder *observability.Recorder, timeout time.Duration, logger *slog.Logger) {
	if err := closeWithin(ctx, timeout, recorder.Close); err != nil {
		logger.Error("closing the call-record writer", "err", err)
	}
}

// openCache connects the node's shared cache and checks it within the startup timeout: a server whose user, memory
// policy or clock is wrong stops the start, and one that does not answer does not
// (internal/platform/kv/README.md「配置与启动」). Without a URL it is the single-core client, and every use stays in this
// process.
func openCache(ctx context.Context, cfg kv.Config, timeout time.Duration, db *pg.DB, tel *telemetry.Telemetry,
	logger *slog.Logger,
) (*kv.Client, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cache, err := kv.Open(ctx, cfg, kv.Deps{
		DB: db, Scope: pg.PlatformScope(), Meter: tel.Metrics.Meter("axiom/kv"), Logger: logger,
	})
	if err != nil {
		return nil, fmt.Errorf("shared cache:\n%w", err)
	}
	return cache, nil
}

// openRetentionDB opens the retention job's own login. Without the URL the job does not run; a configured archive bucket
// without it is refused at startup, because "the archive is on" must not mean a job that never starts.
func openRetentionDB(ctx context.Context, url string, archive bool) (*pg.DB, error) {
	if url == "" {
		if archive {
			return nil, fmt.Errorf("%s is set but %s is not: the archive needs the retention job's own login", "AXIOM_OBJECTSTORE_ENDPOINT", retentionDatabaseURLVar)
		}
		return nil, nil //nolint:nilnil // no URL is a valid state: retention is off
	}
	db, err := pg.Open(ctx, url, pg.WithCompletionReserve(1))
	if err != nil {
		return nil, fmt.Errorf("retention database:\n%w", err)
	}
	if err := observability.CheckRetentionRole(ctx, db, pg.PlatformScope()); err != nil {
		db.Close()
		return nil, fmt.Errorf("retention database:\n%w", err)
	}
	return db, nil
}

// registerRetention adds the job when the node has its login, and says so once when it does not.
func registerRetention(db *pg.DB, archive observability.ArchiveStore, queue *pg.Queue, tel *telemetry.Telemetry, logger *slog.Logger) error {
	if db == nil {
		logger.Info("call-log retention is off: " + retentionDatabaseURLVar + " is not set")
		return nil
	}
	return observability.RegisterRetention(observability.RetentionConfig{
		DB: db, Scope: pg.PlatformScope(), Queue: queue, Store: archive, Logger: logger,
		Meter: tel.Metrics.Meter("axiom/observability"),
	})
}

// openBucket opens a configured bucket, or none: a bucket that is not configured turns off what writes to it (the call
// log's archive leaves every partition in PostgreSQL; the audit chain is not copied off-site).
func openBucket(cfg objectstore.Config) (*objectstore.Client, error) {
	client, err := objectstore.Open(cfg)
	if errors.Is(err, objectstore.ErrNotConfigured) {
		return nil, nil //nolint:nilnil // no bucket is a valid state: what writes to it is off
	}
	return client, err
}

// closeCache removes the heartbeat within timeout; an error leaves the row to expire.
func closeCache(ctx context.Context, cache *kv.Client, timeout time.Duration, logger *slog.Logger) {
	if err := closeWithin(ctx, timeout, cache.Close); err != nil {
		logger.Error("closing the shared cache", "err", err)
	}
}

var errNoAnswer = errors.New("database: " + pg.DatabaseURLVar + ": no answer within AXIOM_STARTUP_TIMEOUT")

// openDatabase connects to the database and checks it within timeout: a server that accepts connections and never
// answers would otherwise hold the node before its listeners serve, where no probe or log reports it.
func openDatabase(ctx context.Context, url string, timeout time.Duration, opts ...pg.Option) (*pg.DB, error) {
	ctx, cancel := context.WithTimeoutCause(ctx, timeout, errNoAnswer)
	defer cancel()
	return checkedDatabase(ctx, url, opts...)
}

// checkedDatabase uses its caller's deadline for the connection and startup checks.
func checkedDatabase(ctx context.Context, url string, opts ...pg.Option) (*pg.DB, error) {
	db, err := pg.Open(ctx, url, opts...)
	if err != nil {
		if errors.Is(context.Cause(ctx), errNoAnswer) {
			return nil, errNoAnswer // the budget read is part of opening, and pgx reports only that the context ended
		}
		return nil, err
	}
	if err := db.Check(ctx, modules()...); err != nil {
		db.Close()
		if errors.Is(context.Cause(ctx), errNoAnswer) {
			return nil, errNoAnswer // pgx reports only that the context ended
		}
		return nil, fmt.Errorf("database: %w", err)
	}
	if err := suppliers.CheckAdapters(ctx, db, pg.PlatformScope()); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func registerExchangeSource(ctx context.Context, db *pg.DB, queue *pg.Queue, exit *egress.Client, logger *slog.Logger, source string) error {
	if source != "ecb" {
		return nil
	}
	return billing.RegisterExchangeSync(ctx, billing.ExchangeSyncConfig{DB: db, Scope: pg.PlatformScope(), Queue: queue, Client: exit, Logger: logger})
}
