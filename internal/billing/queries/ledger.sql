-- name: RequestLedger :many
-- A request's ledger transactions with their entries, oldest first: the ledger half of a call's chain (README.md
-- 「结算与账本」「按请求读账本」). Every transaction of a call carries the call's request ID, and the unique key
-- (request_id, attempt_seq, kind, revision) makes that filter a range scan. Entries are aggregated so one transaction
-- is one row; a transaction that moved nothing has none.
SELECT t.id::text AS id, t.kind, t.attempt_seq, t.revision, t.created_at,
    coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('book', e.book, 'amount', e.amount, 'currency', e.currency))
        ORDER BY e.currency NULLS FIRST, e.book, e.amount)
        FILTER (WHERE e.transaction_id IS NOT NULL), '[]'::jsonb)::text AS entries
FROM billing.transactions t
LEFT JOIN billing.entries e ON e.transaction_id = t.id
WHERE t.request_id = @request_id
GROUP BY t.id, t.kind, t.attempt_seq, t.revision, t.created_at
ORDER BY t.created_at, t.id;

-- name: AccountForfeited :one
-- Whether the account's balance was forfeited on its deactivation: the forfeit transaction is keyed by the account, so
-- this is one probe of the unique key.
SELECT EXISTS(SELECT 1 FROM billing.transactions
    WHERE request_id = @account_id AND attempt_seq = 0 AND kind = 'forfeit' AND revision = 0)::boolean;

-- name: AccountInFlight :one
-- Whether anything can still move the account's money: a pending reservation of any amount and any funding (a plan
-- window of an expired subscription included), or credit frozen for a refund. Pending reservations are few, the calls in
-- flight, so the partial index on them bounds the scan.
SELECT (EXISTS(SELECT 1 FROM billing.reservations r WHERE r.account_id = sqlc.arg(account_id)::uuid AND r.state = 'pending')
    OR EXISTS(SELECT 1 FROM billing.balances b WHERE b.account_id = sqlc.arg(account_id)::uuid AND b.frozen > 0))::boolean;

-- name: ClaimablePlan :one
-- What the account could still spend of its subscription in force, as the plan rules give it: the room left in each
-- window that has not ended by the database's clock (a window that ended lapsed, it does not carry over), voided windows
-- excluded. This is what a deactivation forfeits from the user's view.
SELECT coalesce(sum(w.quota - w.used - w.reserved), 0)::bigint
FROM billing.subscriptions s
JOIN billing.subscription_windows w ON w.subscription_id = s.id
WHERE s.account_id = sqlc.arg(account_id)::uuid AND s.state = 'active' AND w.voided_at IS NULL
    AND w.ends_at > clock_timestamp() AND w.starts_at < s.ends_at;
