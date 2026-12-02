package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"axiom/internal/accounts"
	"axiom/internal/catalog"
	"axiom/internal/gateway"
	"axiom/internal/observability"
	"axiom/internal/operations"
	"axiom/internal/payments"
	"axiom/internal/platform/alert"
	"axiom/internal/platform/egress"
	"axiom/internal/platform/httpserver"
	"axiom/internal/platform/kv"
	"axiom/internal/platform/pg"
	"axiom/internal/platform/telemetry"
	"axiom/internal/suppliers"
)

// nodeDeps are what a test may replace in a core node. A nil prices constructor disables the periodic price job, so
// tests of the listeners and call path never download the production datasets; a test world passes limits sized for
// the shared machines it runs on, not production's. bound, when set, observes the claimed listeners before the
// database check; tests read their actual addresses and check closure on the same handles, without trying to reclaim
// ports another process may have taken.
type nodeDeps struct {
	outbound func(*telemetry.Telemetry) (*egress.Client, error)
	record   func(context.Context, *pg.DB, *telemetry.Telemetry, string, *slog.Logger) (*observability.Recorder, error)
	prices   func(*egress.Client) *catalog.Fetcher
	limits   gateway.Config
	bound    func([]*listening)
}

// serveWith runs a node with deps in place of the production ones: a node without the core role serves its edge, and a
// core node starts its parts, serves, and stops them.
func serveWith(ctx context.Context, environ []string, logger *slog.Logger, deps nodeDeps) error {
	cfg, err := readSettings(environ)
	if err != nil {
		return err
	}
	if !cfg.roles.has(roleCore) {
		return serveWithoutCore(ctx, cfg, logger)
	}
	console, err := loadConsole(cfg, deps.limits)
	if err != nil {
		return err
	}
	n := &coreNode{cfg: cfg, deps: deps, logger: logger, console: console}
	defer n.close()
	if err := n.start(ctx); err != nil {
		return err
	}
	return n.run(ctx)
}

// coreNode holds a core node's parts as start opens them. Each step of start that succeeds records how to undo it
// (onClose), and close undoes them newest first on every way out, so a step that fails leaves exactly the parts before
// it to close and never starts the ones after it. The normal shutdown stops the listeners, the calls, the queue and the
// recorder earlier, in stop's order and under its deadlines; their cleanups are idempotent and then return at once.
// Adding a part is a field here, a step in start, and its cleanup in that step.
type coreNode struct {
	cfg     nodeSettings
	deps    nodeDeps
	logger  *slog.Logger
	console consoleParts

	archive      observability.ArchiveStore // nil without a bucket: the call log stays in PostgreSQL
	replica      *operations.Replica        // nil without a replica bucket
	servers      []*listening
	tel          *telemetry.Telemetry
	db           *pg.DB
	retentionDB  *pg.DB // nil when retention is off
	exit         *egress.Client
	cancelSync   context.CancelFunc // ends the loops and jobs that keep the node's holder alive
	cache        *kv.Client
	recorder     *observability.Recorder
	queue        *pg.Queue
	recovery     *accounts.PasswordRecovery
	registration *accounts.Registration
	requests     httpserver.Telemetry
	routes       nodeRoutes

	cleanups []func()
}

// onClose records how to undo the step that just succeeded.
func (n *coreNode) onClose(cleanup func()) { n.cleanups = append(n.cleanups, cleanup) }

// close undoes every step that succeeded, newest first. Deferring each keeps that order and, like the defers these
// steps once were, still runs the rest if one panics.
func (n *coreNode) close() {
	for _, cleanup := range n.cleanups {
		defer cleanup()
	}
}

// start opens the parts in the order they depend on each other. The listeners are claimed before the slow steps
// (database check, cache, queue, call path), so a taken address is named at once instead of after them.
func (n *coreNode) start(ctx context.Context) error {
	if err := n.openBuckets(); err != nil {
		return err
	}
	if err := n.claimListeners(ctx); err != nil {
		return err
	}
	if err := n.openDatabases(ctx); err != nil {
		return err
	}
	exit, err := n.deps.outbound(n.tel)
	if err != nil {
		return err
	}
	n.exit = exit
	syncCtx, cancelSync := context.WithCancel(ctx)
	n.cancelSync = cancelSync
	n.onClose(cancelSync)
	if err := n.openCache(ctx, syncCtx); err != nil {
		return err
	}
	if err := n.startBackground(ctx, syncCtx); err != nil {
		return err
	}
	return n.openRoutes(ctx)
}

// openBuckets opens the call log's archive bucket and the audit chain's replica bucket, each only if configured.
func (n *coreNode) openBuckets() error {
	archive, err := openBucket(n.cfg.objectstore)
	if err != nil {
		return fmt.Errorf("object store:\n%w", err)
	}
	if archive != nil {
		n.archive = archive
		n.onClose(archive.Close)
	}
	replica, closeReplica, err := openReplica(n.cfg.auditReplica)
	if err != nil {
		return err
	}
	n.replica = replica
	n.onClose(closeReplica)
	return nil
}

// claimListeners claims every listener; the same listeners serve, and shutdown closes them.
func (n *coreNode) claimListeners(ctx context.Context) error {
	servers := listeners(n.cfg)
	if err := listen(ctx, servers); err != nil {
		return err
	}
	n.servers = servers
	n.onClose(func() { closeListeners(servers) })
	if n.deps.bound != nil {
		n.deps.bound(servers)
	}
	return nil
}

// openDatabases opens the telemetry and the checked database, then the retention job's own login. Telemetry is shut
// down if the database refuses the start, so a failed start does not leave it running.
func (n *coreNode) openDatabases(ctx context.Context) error {
	tel, err := telemetry.New()
	if err != nil {
		return err
	}
	db, master, err := openCheckedDatabase(ctx, n.cfg, tel, n.console.master, n.logger)
	if err != nil {
		return errors.Join(err, tel.Shutdown(context.WithoutCancel(ctx)))
	}
	n.tel, n.db = tel, db
	n.onClose(func() {
		_ = tel.Shutdown(context.WithoutCancel(ctx)) //nolint:errcheck // nothing exports yet, so there is nothing to lose
	})
	n.onClose(db.Close) // after the listeners and the recorder close: requests in flight may still need it
	retentionDB, err := openRetentionDB(ctx, n.cfg.retentionURL, n.archive != nil)
	if err != nil {
		return err
	}
	if retentionDB != nil {
		n.retentionDB = retentionDB
		n.onClose(retentionDB.Close)
	}
	n.console.master = master // the same ring, with the check's write version
	return nil
}

// openCache opens the shared store. It opens before the queue: the mail worker's recipient throttles live in it. The
// heartbeat is deleted on every way out, so a restart is not refused for a row that only a crash would leave. It runs
// once the listeners have drained and nothing prechecks any more, and before the database closes.
func (n *coreNode) openCache(ctx, syncCtx context.Context) error {
	cache, stopCache, err := openNodeCache(ctx, syncCtx, n.cfg, n.console.master, n.db, n.tel, n.logger)
	if err != nil {
		return err
	}
	n.cache = cache
	n.onClose(stopCache)
	return nil
}

// startBackground starts what serves the call path and outlives it: the call-record writer, the alert signals and the
// job queue, then the alert sampler. A failure on the way closes the writer and the signals it started before it
// returns. Once all have started, every way out stops the queue, then closes the recorder, then ends the sampler and
// closes the signals: the calls and the jobs feed the writer, and the sampler resolves the writer's lag only once it
// drained. The normal shutdown stops the queue and the recorder earlier, with the shutdown deadline, and a second Stop
// or Close does nothing.
func (n *coreNode) startBackground(ctx, syncCtx context.Context) error {
	timeout := n.cfg.shutdownTimeout
	recorder, err := n.deps.record(syncCtx, n.db, n.tel, n.cfg.callLogDir, n.logger)
	if err != nil {
		if recorder != nil {
			closeRecorder(syncCtx, recorder, timeout, n.logger)
		}
		return err
	}
	signals := alert.New(syncCtx, n.db, pg.PlatformScope(), n.logger)
	n.console.paymentSignals = payments.NewSignalState()
	if err := n.startQueue(syncCtx, signals); err != nil {
		closeRecorder(syncCtx, recorder, timeout, n.logger)
		if closeErr := closeWithin(syncCtx, timeout, signals.Close); closeErr != nil {
			n.logger.Error("closing alert signals", "err", closeErr)
		}
		return err
	}
	n.recorder = recorder
	n.console.datasets = datasetReader(n.deps.prices, n.exit)
	n.onClose(startAlerts(ctx, n.db, recorder, &n.console, n.logger, signals))
	n.onClose(func() { closeRecorder(ctx, recorder, timeout, n.logger) })
	n.onClose(func() {
		n.cancelSync()
		stopQueue(ctx, n.queue, timeout, n.logger)
	})
	return nil
}

// openRoutes starts the accounts module and the call path and builds the listeners' handlers. Every way out ends the
// call path's loops; the normal shutdown does it earlier, after the drain.
func (n *coreNode) openRoutes(ctx context.Context) error {
	requests, err := requestTelemetry(n.tel)
	if err != nil {
		return err
	}
	routes, err := n.console.routes(ctx, n.db, n.tel, n.logger, n.recorder, n.exit, n.cache, n.recovery, n.registration)
	if err != nil {
		return err
	}
	n.requests, n.routes = requests, routes
	n.onClose(routes.calls.stop)
	return nil
}

// run attaches the handlers to the listeners start claimed, serves until ctx ends, and then shuts the node down in
// stop's order.
func (n *coreNode) run(ctx context.Context) error {
	health := httpserver.Health{Metrics: n.tel.MetricsHandler()}
	node(n.servers, n.cfg, n.routes, &health, n.logger, n.requests)
	served := startServing(n.cfg.roles, n.servers, n.logger)
	// Not ready until a routing snapshot can route, which startCallPath has already published or will on its next
	// rebuild.
	stopAnnouncing := announceReady(ctx, n.routes.calls.ready, readinessEvery, &health, n.logger)
	stopped := awaitEnd(ctx, served, n.routes.calls.reaped, n.cache.Lost())
	n.cancelSync()
	stopAnnouncing()
	timeout := n.cfg.shutdownTimeout
	n.logger.Info("shutting down", "timeout", timeout.String(), "edge_delay", drainDelay(timeout).String())
	err := n.stop(context.WithoutCancel(ctx), &health)
	return errors.Join(stopped, err)
}

// stop stops what start started, in an order that loses nothing it need not: it reports not ready and refuses new
// requests, waits for the edge to stop routing here, then stops the listeners and drains the calls and their settlements
// together under one deadline, so a long stream gets the whole AXIOM_SHUTDOWN_TIMEOUT and the two stages cannot add up
// to more. The calls are aborted and settled within the same deadline. Then the loops that keep the holder alive end,
// and the queue and the recorder, which the calls may still have fed, drain together under a deadline of their own: a
// slow job cannot use up the recorder's time, and a stream that used the drain's time does not take their deadline with
// it. Health also finishes bounded paid probes and flushes their costs before the database closes;
// deploy/compose.yaml's stop_grace_period covers every stage and the edge delay.
func (n *coreNode) stop(ctx context.Context, health *httpserver.Health) error {
	timeout, calls := n.cfg.shutdownTimeout, n.routes.calls
	beginDrain(health, timeout)
	drainCtx, cancelDrain := context.WithTimeout(ctx, timeout)
	defer cancelDrain()
	// The listeners and the calls wait on the same deadline: a call in flight is also a request the listener waits for,
	// so running the two side by side makes the deadline the whole answer instead of one stage's share of it. The
	// calls abort early enough inside it to settle.
	drained := make(chan struct{})
	go func() {
		defer close(drained)
		calls.Drain(drainCtx)
	}()
	err := shutdown(drainCtx, n.servers)
	<-drained
	calls.stop()
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var queueErr error
	done := make(chan struct{})
	go func() {
		defer close(done)
		queueErr = n.queue.Stop(ctx)
	}()
	recorderErr := n.recorder.Close(ctx)
	<-done
	return errors.Join(err, queueErr, recorderErr)
}

// startQueue starts the queue with supplier syncing and the price datasets' daily round on the syncs queue, and charge
// reconciliation, the ledger's daily check and the expiry of credit on the money queue. Each queue has its own workers,
// so a burst of syncs cannot hold a money job back (internal/platform/README.md「任务队列」). It reaches the suppliers and
// the datasets through exit, the client the whole node shares.
func (n *coreNode) startQueue(ctx context.Context, signals *alert.Bus) error {
	db, cfg, console, exit, tel, logger := n.db, n.cfg, n.console, n.exit, n.tel, n.logger
	queue := db.NewQueue(logger, pg.PlatformScope(), tel.Metrics.Meter("axiom/pg"))
	n.queue = queue
	mailer, err := startMailer(ctx, db, queue, cfg.smtp, n.cache, console.masterKeys, console.master, logger)
	if err != nil {
		return err
	}
	recovery, registration, err := registerNotifications(db, queue, mailer, console.master, console.hashes, exit, console.places, logger)
	if err != nil {
		return err
	}
	n.recovery, n.registration, n.console.mailer = recovery, registration, mailer
	if err := suppliers.RegisterSync(suppliers.SyncConfig{
		DB: db, Scope: pg.PlatformScope(), Keys: console.master, Egress: exit, Queue: queue, Logger: logger, Rates: exchangeBases,
		LowBalance: observability.LowBalanceLines,
	}); err != nil {
		return err
	}
	if err := n.registerCatalogJobs(ctx); err != nil {
		return err
	}
	if err := registerExchangeSource(ctx, db, queue, exit, logger, cfg.exchangeSource); err != nil {
		return err
	}
	if err := registerSalePrices(db, queue); err != nil {
		return err
	}
	// What the operations agent asked the owner to approve expires once its time is up, on whichever node leads the
	// queue (docs/domains/operations.md「风险分级与审批」).
	// The cap counters are added up again from the money they count; a scope where they differ is paused until the
	// owner repairs it (docs/domains/operations.md「转账的累计金额上限」).
	// Every committed audit entry is linked into a hash chain after it commits, and the whole chain is checked daily
	// and copied to the replica bucket; each UTC day ends with the owner's digest (docs/domains/operations.md「审计」).
	if err := errors.Join(operations.RegisterExpiry(db, pg.PlatformScope(), queue, logger),
		operations.RegisterReconcile(db, pg.PlatformScope(), queue, logger),
		operations.RegisterAuditChain(db, pg.PlatformScope(), queue, logger),
		operations.RegisterAuditDigest(db, pg.PlatformScope(), queue, logger),
		registerAuditReplica(db, queue, n.replica, logger)); err != nil {
		return err
	}

	if err := registerBillingJobs(db, queue, tel, logger); err != nil {
		return err
	}
	// The call log's partitions move to the object store and leave PostgreSQL on the archive queue; with no bucket
	// they stay, because a drop without a confirmed archive loses records. It connects as its own login, so SQL run as
	// the application cannot own or drop the log tables.
	if err := registerRetention(n.retentionDB, n.archive, queue, tel, logger); err != nil {
		return err
	}
	if err := suppliers.RegisterReconcile(suppliers.ReconcileJobConfig{
		DB: db, Scope: pg.PlatformScope(), Queue: queue, Logger: logger,
	}); err != nil {
		return err
	}
	// Orders past their deadline expire every minute, on whichever node leads the queue
	// (docs/domains/payments.md「补单与过期」). Callbacks and polling register the same protocol plugins.
	if err = registerPaymentJobs(db, console.master, exit, logger, queue, signals, console.paymentSignals, cfg.valkey.NodeID); err != nil {
		return err
	}
	return queue.Start(ctx)
}

// registerCatalogJobs keeps both catalog schedules on the node's shared queue and egress client.
func (n *coreNode) registerCatalogJobs(ctx context.Context) error {
	db, queue, exit, prices, logger := n.db, n.queue, n.exit, n.deps.prices, n.logger
	if err := catalog.RegisterPages(ctx, catalog.PageJobConfig{DB: db, Scope: pg.PlatformScope(), Queue: queue, Client: exit, Logger: logger}); err != nil {
		return err
	}
	if prices == nil {
		return nil
	}
	return catalog.RegisterSync(ctx, catalog.SyncJobConfig{DB: db, Scope: pg.PlatformScope(), Queue: queue, Fetcher: prices(exit), Logger: logger, Meter: n.tel.Metrics.Meter("axiom/catalog")})
}
