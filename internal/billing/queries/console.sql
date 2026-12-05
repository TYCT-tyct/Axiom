-- What the console reads of an account's money (README.md「控制台的读取」). They run in the account's scope and take no
-- lock: a page may show a figure a moment old.

-- name: ReadBalance :many
SELECT site_id, balance, floor, reserved, frozen FROM billing.balances WHERE account_id = @account_id;

-- name: SpentThisMonth :one
-- What the subjects, the account's workspaces, have been charged since the month's first instant, which the caller
-- computes once (MonthStart). Every charge is counted on its workspace once, and on its key, which is why keys are not
-- summed too. A row counts only for the site and account the workspaces belong to, as AccountsMoney counts it.
SELECT coalesce(sum(spent), 0)::bigint FROM billing.spend
WHERE subject = ANY (@subjects::uuid[]) AND site_id = @site_id AND account_id = @account_id AND window_start >= @since;

-- name: AccountsMoney :many
-- Each account's balance and month's spending, as ReadBalance and SpentThisMonth read one account's, for a page of an
-- admin list. Accounts and workspaces come as parallel arrays of (site, account) and (site, account, workspace): a
-- balance or spending row counts only for the site and account that own it. An account with no balance row has nothing.
WITH a AS (SELECT unnest(@sites::uuid[]) AS site_id, unnest(@accounts::uuid[]) AS account_id),
w AS (
    SELECT unnest(@workspace_sites::uuid[]) AS site_id, unnest(@workspace_accounts::uuid[]) AS account_id,
        unnest(@workspaces::uuid[]) AS subject
)
SELECT a.site_id::uuid AS site_id, a.account_id::uuid AS account_id, coalesce(b.balance, 0)::bigint AS balance,
    coalesce(s.spent, 0)::bigint AS spent
FROM a
LEFT JOIN billing.balances b ON b.account_id = a.account_id AND b.site_id = a.site_id
LEFT JOIN (
    SELECT w.site_id, w.account_id, sum(sp.spent) AS spent
    FROM w JOIN billing.spend sp ON sp.subject = w.subject AND sp.site_id = w.site_id AND sp.account_id = w.account_id
    WHERE sp.window_start >= @since
    GROUP BY w.site_id, w.account_id
) s ON s.site_id = a.site_id AND s.account_id = a.account_id;

-- name: ReadKeysUsed :many
-- What each key has spent and holds reserved in the window of its own reset that holds the database's today, as
-- admission counts it (ReadUsage).
WITH k AS (
    SELECT (@keys::uuid[])[i]::uuid AS key_id, (@resets::text[])[i]::text AS reset
    FROM generate_subscripts(@keys::uuid[], 1) AS i
)
SELECT k.key_id, coalesce(sum(s.spent + s.reserved), 0)::bigint AS used
FROM k
LEFT JOIN billing.spend s ON s.subject = k.key_id
    AND s.window_start >= billing.window_from(k.reset, clock_timestamp())
    AND s.window_start < billing.window_to(k.reset, clock_timestamp())
GROUP BY k.key_id;

-- name: StatementPage :many
-- Every branch is limited using only transaction columns, then the merged page is materialized before any entry
-- aggregation. Putting an entry predicate inside either limit makes deep pages aggregate the whole prefix.
WITH page AS MATERIALIZED (
    SELECT * FROM (
        (SELECT t.id, t.seq, t.created_at, t.kind, t.request_id, t.revision
        FROM billing.transactions t
        WHERE t.account_id = @account_id AND t.seq < @after_seq::bigint
        ORDER BY t.seq DESC
        LIMIT @max)
        UNION ALL
        (SELECT t.id, t.seq, t.created_at, t.kind, t.request_id, t.revision
        FROM billing.transactions t
        WHERE t.account_id = @account_id AND t.seq IS NULL AND (t.created_at, t.id) < (@after_at::timestamptz, @after_id::uuid)
        ORDER BY t.created_at DESC, t.id DESC
        LIMIT @max)
    ) candidates
    ORDER BY seq DESC NULLS LAST, created_at DESC, id DESC
    LIMIT @max
)
SELECT p.id, p.created_at, p.kind, p.request_id, coalesce(p.seq, 0)::bigint AS seq,
    (-coalesce(e.debit, 0))::bigint AS amount, coalesce(b.source, '')::text AS source,
    (CASE WHEN p.kind IN ('freeze', 'unfreeze') THEN
        (p.revision - coalesce((SELECT t.revision FROM billing.transactions t
            WHERE t.account_id = @account_id AND t.request_id = p.request_id AND t.attempt_seq = 0
                AND t.kind = p.kind AND t.revision < p.revision
            ORDER BY t.revision DESC LIMIT 1), 0)) * CASE WHEN p.kind = 'freeze' THEN 1 ELSE -1 END
        WHEN p.kind = 'refund' THEN -coalesce(e.debit, 0) ELSE 0 END)::bigint AS frozen_change,
    (SELECT ba.balance FROM billing.balances ba WHERE ba.account_id = @account_id)::bigint AS balance,
    (SELECT ba.frozen FROM billing.balances ba WHERE ba.account_id = @account_id)::bigint AS frozen
FROM page p
LEFT JOIN LATERAL (SELECT sum(e.amount)::bigint AS debit FROM billing.entries e
    WHERE e.transaction_id = p.id AND e.book = 'user_balance') e ON true
LEFT JOIN billing.credit_batches b ON p.kind = 'credit' AND b.id = p.request_id
ORDER BY p.seq DESC NULLS LAST, p.created_at DESC, p.id DESC;

-- name: ReadKeyUsages :many
-- All usage fields for one bounded page, with one clock and one database round trip.
WITH k AS (
    SELECT (@keys::uuid[])[i]::uuid AS key_id, (@resets::text[])[i]::text AS reset
    FROM generate_subscripts(@keys::uuid[], 1) AS i
), t AS MATERIALIZED (SELECT clock_timestamp() AS now)
SELECT k.key_id,
    coalesce(sum(s.spent), 0)::bigint AS total,
    coalesce(sum(s.spent) FILTER (WHERE s.window_start >= billing.window_from('daily', t.now)), 0)::bigint AS daily,
    coalesce(sum(s.spent) FILTER (WHERE s.window_start >= billing.window_from('weekly', t.now)), 0)::bigint AS weekly,
    coalesce(sum(s.spent) FILTER (WHERE s.window_start >= billing.window_from('monthly', t.now)), 0)::bigint AS monthly,
    coalesce(sum(s.spent + s.reserved) FILTER (WHERE s.window_start >= billing.window_from(k.reset, t.now)
        AND s.window_start < billing.window_to(k.reset, t.now)), 0)::bigint AS limited,
    coalesce(sum(s.spent) FILTER (WHERE s.window_start >= billing.window_from(k.reset, t.now)
        AND s.window_start < billing.window_to(k.reset, t.now)), 0)::bigint AS window_spent,
    coalesce(sum(s.reserved) FILTER (WHERE s.window_start >= billing.window_from(k.reset, t.now)
        AND s.window_start < billing.window_to(k.reset, t.now)), 0)::bigint AS window_reserved,
    CASE WHEN k.reset = '' THEN '0001-01-01 00:00:00+00'::timestamptz ELSE billing.window_to(k.reset, t.now) END::timestamptz AS resets_at
FROM k CROSS JOIN t
LEFT JOIN billing.spend s ON s.subject = k.key_id
GROUP BY k.key_id, k.reset, t.now;

-- name: ReadKeyDailySpend :many
-- Only the visible page's keys and fourteen UTC days, including today. No call history is read.
WITH t AS MATERIALIZED (SELECT date_trunc('day', clock_timestamp(), 'UTC') AS today)
SELECT s.subject, s.window_start, s.spent
FROM billing.spend s CROSS JOIN t
WHERE s.subject = ANY(@keys::uuid[]) AND s.spent > 0
  AND s.window_start >= t.today - interval '312 hours'
  AND s.window_start < t.today + interval '24 hours'
ORDER BY s.subject, s.window_start;
