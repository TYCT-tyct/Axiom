package main

// The AXIOM_* variables this program reads. One name each: the code that reads a variable, the code that reports a bad
// one, and the listener log must not disagree about its spelling. The connection strings' names are in pg, which also
// reports on them, and the shared cache's in kv.
const (
	publicAddrVar            = "AXIOM_PUBLIC_ADDR"
	adminAddrVar             = "AXIOM_ADMIN_ADDR"
	probesAddrVar            = "AXIOM_PROBES_ADDR"
	startupTimeoutVar        = "AXIOM_STARTUP_TIMEOUT"
	shutdownTimeoutVar       = "AXIOM_SHUTDOWN_TIMEOUT"
	masterKeyFileVar         = "AXIOM_MASTER_KEY_FILE"
	retentionDatabaseURLVar  = "AXIOM_RETENTION_DATABASE_URL"
	keyHashFileVar           = "AXIOM_KEY_HASH_FILE"
	identityKeyFileVar       = "AXIOM_IDENTITY_KEY_FILE"
	callLogDirVar            = "AXIOM_CALL_LOG_DIR"
	webAssetsDirVar          = "AXIOM_WEB_ASSETS_DIR"
	hashConcurrencyVar       = "AXIOM_HASH_CONCURRENCY"
	hashWaitVar              = "AXIOM_HASH_WAIT"
	nodeRolesVar             = "AXIOM_NODE_ROLES"
	adminSourcesVar          = "AXIOM_ADMIN_SOURCES"
	nodeAddrVar              = "AXIOM_NODE_ADDR"
	operationsAddrVar        = "AXIOM_OPERATIONS_ADDR"
	operationsSourcesVar     = "AXIOM_OPERATIONS_SOURCES"
	coreURLVar               = "AXIOM_CORE_URL"
	mcpAddrVar               = "AXIOM_MCP_ADDR"
	operationsURLVar         = "AXIOM_OPERATIONS_URL"
	operationsTokenFileVar   = "AXIOM_OPERATIONS_TOKEN_FILE"
	mcpTokenFileVar          = "AXIOM_MCP_TOKEN_FILE" // #nosec G101 -- the name of a variable, not a credential
	nodeTLSDirVar            = "AXIOM_NODE_TLS_DIR"
	trustedProxiesVar        = "AXIOM_TRUSTED_PROXIES"
	githubTokenVar           = "AXIOM_GITHUB_TOKEN" // #nosec G101 -- the name of a variable, not a credential
	migrateConnectTimeoutVar = "AXIOM_MIGRATE_CONNECT_TIMEOUT"
	migrateTimeoutVar        = "AXIOM_MIGRATE_TIMEOUT"
)
